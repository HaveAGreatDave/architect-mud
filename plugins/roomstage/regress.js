// Room Stage regression suite, run by tests/regress.js (never loaded in production). Covers the
// archetype each sold furniture item is drawn as, the spot stamped when a piece lands, the layout's
// seats and stations, the `room` verb's gating, the position relay and `arrange`. Every row it makes is in a
// throwaway zone and removed in the finally.
import { emit, on, off } from '../../server/engine/events.js';
import { world, getZone, registerTransientZone, removeTransientZone, setApartmentCache, getZoneFurniture, deleteFurnitureWhere, insertFurniture, updateFurniture, deleteFurniture, setDoorCache, deleteDoorCache, doorOnLink } from '../../server/engine/world.js';
import { getBroadcast, setBroadcast } from '../../server/engine/messaging.js';
import { getItem, getItemCache } from '../../server/engine/items-cache.js';
import { giveItemById } from '../../server/engine/inventory.js';
import { query } from '../../server/models/db.js';
import { layRows, seatsClash, archetypeOf, roomLayout, resolveSpot, dimsOf, roomFree, onFoot, roomNearFree, roomPath, seatApproach, rowDrawn, coverOf, formOf, roomSpecOf, FLAT_ROOM, openingCrossed, openingInside, placeSpot, spotFits, cleanSpot, pieceHangs, stairSpecOf, flightOf, flightAt, climbPace } from '../../client/shared/room-layout.js';
import { registerMoveGate } from '../../server/engine/movement-gates.js';
import { _test, buildingRoomsNear, withDoors } from './index.js';
import { roomsThroughWindows, windowsOf } from './sight.js';
import { m2t } from '../../client/shared/world-scale.js';
import { pieceActs } from '../../client/shared/room-acts.js';
import { ritualOf, actOfDrug } from './acts.js';
import { fillLevel, fillOf, noteView, _fillTest } from './fill.js';
import { decorOf, decorPieces, isDecorId, dropDecor, _decorTest } from './decor-pieces.js';
import { spotFits as fitsByHand } from '../../client/shared/room-layout.js';

// what each kind of sold piece should be drawn as
const EXPECT = {
  item_furn_barstool_wreck: 'seat', item_furn_corpcore_bench: 'bench', item_furn_busted_sofa: 'sofa', item_furn_sleep_pod: 'bed',
  item_furn_crt_relic: 'screen', item_furn_fridge_coldbox: 'cold', item_furn_stove_hobline: 'hob', item_furn_microwave_pulsebox: 'hob',
  item_furn_counter_slab: 'surface', item_space_heater: 'small', item_furn_payphone_husk: 'prop', item_furn_freezer_ironchill: 'cold',
};
const TV = 'item_furn_datavision_tv', SOFA = 'item_furn_busted_sofa', FRIDGE = 'item_furn_fridge_coldbox', STOOL = 'item_furn_barstool_wreck';

// A resident in a furnished flat: placed when the Stage opens, then walked round the furniture.
async function residents(check) {
  const Z = '__roomstage_test_home__', N = '__roomstage_test_npc__', G = '__roomstage_test_guest__';
  const zone = { id: Z, name: Z, flags: { is_apartment: true }, exits: {}, players: new Set(), npcs: new Set([N, G]), enemies: new Set(), corpses: new Set() };
  world.zones.set(Z, zone);
  const npc = { id: N, name: 'Test Resident', zone_id: Z, home_zone: Z, flags: {}, posture: 'standing' }, guest = { id: G, name: 'Test Guest', zone_id: Z, home_zone: 'elsewhere', flags: {}, posture: 'standing' };
  world.npcs.set(N, npc); world.npcs.set(G, guest);
  try {
    npc.sex = 'female'; npc.flags.figure = { head: 3 };
    const told = _test.peopleIn(Z, []).find((p) => p.id === N);
    check('the room tells the client an NPC\'s sex and settled figure', told?.sex === 'female' && told?.figure?.head === 3, JSON.stringify(told));
    // an enemy with a fauna model is sent as a beast; one without, or dead, isn't
    {
      const E = '__roomstage_test_hound__', E2 = '__roomstage_test_rat__';
      world.enemies.set(E, { instanceId: E, name: 'gutter hound', zoneId: Z, flags: { fauna: 'quadruped/hound' } });
      world.enemies.set(E2, { instanceId: E2, name: 'rat', zoneId: Z, flags: {} });
      zone.enemies.add(E); zone.enemies.add(E2);
      try {
        const b = _test.beastsIn(Z);
        check('an enemy with a fauna model is sent to the Stage as a beast', b.length === 1 && b[0].id === E && b[0].fauna === 'quadruped/hound', JSON.stringify(b));
        world.enemies.get(E)._dead = true;
        check('a dead beast is not sent', _test.beastsIn(Z).length === 0);
      } finally { zone.enemies.delete(E); zone.enemies.delete(E2); world.enemies.delete(E); world.enemies.delete(E2); }
    }
    delete npc.flags.figure;
    // no settled look: the figure is read off their own words, and the examine line and the Stage agree on bed
    {
      npc.sex = 'male'; npc.description = 'A huge man with a grey beard.';
      npc.flags.clothing_layers = ['a red wool sweater', 'black work trousers and steel-capped boots', 'boxer shorts'];
      const fig = _test.peopleIn(Z, []).find((p) => p.id === N)?.figure;
      check('figure from text: the sweater, its colour and cloth', fig?.text === 1 && fig.cut === 'sweater' && fig.top?.[0] > 150 && fig.fabric_top === 'knit', JSON.stringify(fig));
      check('figure from text: legs, boots, beard and build', fig?.legs?.[0] < 40 && fig.boots === 'steeltoe' && fig.facial && fig.weight >= 0.7, JSON.stringify(fig));
      npc.flags.figure = { head: 2 };
      check('figure from text: an authored look stands alone', _test.peopleIn(Z, []).find((p) => p.id === N)?.figure?.cut === undefined);
      delete npc.flags.figure;
      npc._undressed = true;
      check('undressed for bed at home is dressed for sleep', _test.occasionOf(npc, Z, false) === 'sleep');
      npc._undressed = false;
      delete npc.flags.clothing_layers; delete npc.description;
    }
    // a mood: the base one from content, a transient one over it, and nothing asleep
    {
      const { setNpcMood } = await import('../../server/engine/npc-mood.js');
      npc.flags.mood = 'sad';
      check('an NPC\'s resting mood goes to the client', _test.peopleIn(Z, []).find((p) => p.id === N)?.mood?.m === 'sad');
      setNpcMood(npc, 'angry', { i: 1, secs: 30 });
      const m = _test.peopleIn(Z, []).find((p) => p.id === N)?.mood;
      check('a transient mood wins over the resting one, with its time left', m?.m === 'angry' && m.s > 0 && m.s <= 30, JSON.stringify(m));
      check('a weaker mood does not cut a stronger one short', !setNpcMood(npc, 'happy', { i: 0.3 }));
      npc._ai = { homeSleeping: true };
      check('asleep, no mood shows', !_test.peopleIn(Z, []).find((p) => p.id === N)?.mood);
      delete npc._ai; npc._mood = null; delete npc.flags.mood;
    }
    // asleep, as the room text tags them: on the bed rather than stood by the door, and the sofa or a chair after it
    {
      const bed = { id: 'p-bed', name: 'a bed', arche: 'bed' }, sofa = { id: 'p-sofa', name: 'a sofa', arche: 'sofa' }, chair = { id: 'p-chair', name: 'a chair', arche: 'seat' };
      npc._ai = { homeSleeping: true };
      const a = _test.peopleIn(Z, [chair, sofa, bed]).find((p) => p.id === N);
      check('a resident asleep is laid on the bed, and the room says asleep', a?.asleep === true && a.posture === 'lying' && a.on === 'p-bed', JSON.stringify(a));
      const b = _test.peopleIn(Z, [chair]).find((p) => p.id === N);
      check('asleep with no bed or sofa, they doze in a chair', b?.posture === 'sitting' && b.on === 'p-chair', JSON.stringify(b));
      npc._ai = { dosedOut: true };
      const c = _test.peopleIn(Z, [bed]).find((p) => p.id === N);
      check('out cold is said as out cold, not asleep', c?.out === true && !c.asleep && c.posture === 'lying', JSON.stringify(c));
      delete npc._ai;
      npc.flags.personality = 'guard';
      check('a guard idles as a guard', _test.peopleIn(Z, []).find((p) => p.id === N)?.manner === 'guard');
      npc.flags.personality = 'bartender';
      check('a barkeep off shift idles as anybody does', !_test.peopleIn(Z, []).find((p) => p.id === N)?.manner);
      delete npc.flags.personality;
    }
    // what they're dressed for, and against: the occasion and the temperature band go to the client, unless a look
    // was authored for it, which goes over their own instead
    {
      const d = (asleep, feel, who = npc) => _test.dressedAs(who, Z, asleep, feel);
      check('a resident awake at home is dressed for home', d(false, 0).wear?.occasion === 'home' && !d(false, 0).wear.feel, JSON.stringify(d(false, 0)));
      check('asleep at home, for bed', d(true, 0).wear?.occasion === 'sleep');
      check('a visitor in the morning keeps the clothes they came in', !d(false, 0, guest).wear, JSON.stringify(d(false, 0, guest)));
      check('a cold room is a band to dress against, and a hot one', d(false, -0.8).wear?.feel === -2 && d(false, 0.2).wear?.feel === 1 && d(false, 0.2, guest).wear?.feel === 1);
      npc.flags.figure_sleep = { cut: 'slip' }; npc.flags.figure_cold = { cut: 'parka', hat: 'beanie' };
      const bed = d(true, 0), cold = d(false, -0.8);
      check('an authored look for bed goes over their own, and the client is told nothing to add', bed.figure?.cut === 'slip' && !bed.wear, JSON.stringify(bed));
      check('an authored look for the cold does too, and they are still dressed for home', cold.figure?.cut === 'parka' && cold.wear?.occasion === 'home' && !cold.wear.feel, JSON.stringify(cold));
      delete npc.flags.figure_sleep; delete npc.flags.figure_cold;
      const p = _test.peopleIn(Z, []).find((q) => q.id === N);
      check('the room sends what to dress them for', p?.wear?.occasion === 'home', JSON.stringify(p));
    }
    // a shower stall is somewhere you walk into: the middle of it is free floor with its station there; a bath isn't
    {
      const spec = { w: 4, d: 4, h: 2.6 };
      for (const [form, open] of [['stall', true], ['bath', false]]) {
        const rows = [{ id: 'sh_' + form, name: 'shower', object_type: 'shower', flags: { look: { arche: 'shower', form }, spot: { wall: 'back', along: 0.5 } } }];
        const L = roomLayout(spec, layRows(rows, spec).pieces), p = L.placed[0];
        check(`a ${form} you ${open ? 'can' : "can't"} stand in`, !!p && roomFree(L, p.u, p.v) === open, p ? [p.u, p.v, p.form] : 'not placed');
        if (open) check('...with its station under the head', L.stations.some((s) => s.piece === p.id && Math.hypot(s.u - p.u, s.v - p.v) < 0.01));
      }
    }
    // you can climb on a chair or a bed, but nobody else walks through one or stands in it (room-layout.js onFoot)
    {
      const spec = { w: 5, d: 6, h: 2.6 };
      const rows = [
        { id: 'ch', name: 'chair', object_type: 'furniture', flags: { interactions: ['sit'], look: { arche: 'seat', form: 'chair' }, spot: { at: [0, 3], turn: 0 } } },
        { id: 'bd', name: 'bed', object_type: 'furniture', flags: { interactions: ['lie'], look: { arche: 'bed' }, spot: { wall: 'back', along: 0.3 } } },
      ];
      const L = roomLayout(spec, layRows(rows, spec).pieces), F = onFoot(L);
      const inside = (p) => L.climb.some(([a, b, c, e]) => p[0] > a && p[0] < b && p[1] > c && p[1] < e);
      const ch = L.placed.find((p) => p.id === 'ch'), bd = L.placed.find((p) => p.id === 'bd');
      check('you can still step up on a chair', !!ch && roomFree(L, ch.u, ch.v) && !roomFree(F, ch.u, ch.v), JSON.stringify(ch && [ch.u, ch.v]));
      const near = [ch, bd].filter(Boolean).map((p) => roomNearFree(L, p.u, p.v, 1.8));
      check('a spot asked for on a chair or a bed is on the floor beside it', near.length === 2 && near.every((p) => p && !inside(p)), JSON.stringify(near));
      const seat = L.seats.find((s) => s.piece === 'ch'), go = seat && seatApproach(L, seat, 1.8);
      check('the spot to sit down from is off the chair', !!go && !inside(go), JSON.stringify(go));
      const path = ch && roomPath(L, [ch.u - 1.2, ch.v], [ch.u + 1.2, ch.v]), on = [];
      for (let i = 1; path && i < path.length; i++) for (let k = 0; k <= 20; k++) { const a = path[i - 1], b = path[i], p = [a[0] + (b[0] - a[0]) * k / 20, a[1] + (b[1] - a[1]) * k / 20]; if (inside(p)) on.push(p); }
      check('a way past a chair goes round it, not over it', !!path && !on.length, JSON.stringify({ path, on: on.slice(0, 3) }));
    }
    // somebody with a habit sits at a table to it (client/shared/table-stash.js): a chair pulled up to one, its
    // kit on the top in front of them, worked down one at a time; no table, or no habit, and there's no session
    {
      const { stashAt, kitOf } = await import('../../client/shared/table-stash.js');
      const spec = { w: 6, d: 7, h: 2.7 }, free = { seats: new Set(), pieces: new Set() };
      const rows = [
        { id: 't', name: 'kitchen table', object_type: 'furniture', flags: { look: { arche: 'table', form: 'dining' }, spot: { at: [0, 3.5], turn: 0 } } },
        { id: 'c', name: 'chair', object_type: 'furniture', flags: { interactions: ['sit'], look: { arche: 'seat', form: 'chair' }, spot: { at: [0, 4.3], turn: 0 } } },
      ];
      const L = roomLayout(spec, layRows(rows, spec).pieces), l = { main: Z, at: [2, 5], L };
      const habit = { id: '__habit', flags: { booze_habit: 'whisky' } }, none = { id: '__none', flags: {} };
      const job = _test.life.sessionJob(habit, l, L, free);
      check('somebody with a habit sits at the table to it', job?.kind === 'session' && job.on === 'c' && job.stash?.k === 'drink' && Math.abs(job.stash.at[2] - 0.76) < 0.01, JSON.stringify(job));
      check('...somebody without one does not', !_test.life.sessionJob(none, l, L, free));
      check('...and a room with no table has no session', !_test.life.sessionJob(habit, l, roomLayout(spec, layRows([rows[1]], spec).pieces), free));
      const s = { k: 'snort', of: 4, beat: kitOf('snort').beat };
      const first = stashAt(s, 1000), taking = stashAt(s, s.beat * 0.9), next = stashAt(s, s.beat * 1.1), over = stashAt(s, s.beat * 4 + 10);
      check('the kit goes down one at a time, on the clip that takes it', first.left === 4 && first.clip === 'sitCut' && taking.clip === 'sitLine' && taking.left === 3 && next.left === 3 && over.done && over.left === 0,
        JSON.stringify({ first, taking, next, over }));
    }
    // a meal is cooked at the hob; the camping stove on the floor is for a flat with no hob
    {
      const spec = { w: 6, d: 7, h: 2.7 }, row = (id, arche) => ({ id, name: id, object_type: 'furniture', flags: { look: { arche } } }), free = { seats: new Set(), pieces: new Set() };
      const cooks = (rows) => {
        const L = roomLayout(spec, layRows(rows, spec).pieces), how = new Set();
        for (let i = 0; i < 24; i++) {
          const l = { main: Z, at: [3, 3], L }, who = { id: '__cook_' + i };
          if (!_test.life.mealJob(who, l, L, free)) { how.add('none'); continue; }
          l.meal.stage = 'get';
          how.add(_test.life.mealJob(who, l, L, free)?.clip || 'stuck');
        }
        return [...how].join();
      };
      check('with a hob in the flat, everybody cooks at it', cooks([row('fridge', 'cold'), row('hob', 'hob')]) === 'stir', cooks([row('fridge', 'cold'), row('hob', 'hob')]));
      check('with none, they cook on the floor', cooks([row('fridge', 'cold')]) === 'squatStir', cooks([row('fridge', 'cold')]));
      // getting it out of the fridge is the door held open and a look in, not a rummage at a shut one
      {
        const L = roomLayout(spec, layRows([row('fridge', 'cold'), row('hob', 'hob')], spec).pieces), l = { main: Z, at: [3, 3], L };
        const job = _test.life.mealJob({ id: '__fridge' }, l, L, free);
        check('a meal starts at the fridge with its door open and a look in', job?.clip === 'fridgeLook' && job.openPiece === 'fridge', JSON.stringify(job));
      }
      // a wardrobe offers a change of clothes (the Room Stage opens your gear for it); nothing else does
      check('a wardrobe offers Change clothes, which opens the Pack', pieceActs({ arche: 'wardrobe', name: 'wardrobe', container: true }).some((a) => a.verb === 'dress' && a.cmd === 'roompack' && a.label === 'Change clothes')
        && !pieceActs({ arche: 'cold', name: 'fridge', container: true }).some((a) => a.verb === 'dress'));
      // NOBODY WALKS THROUGH ANYBODY: a route goes round somebody stood in the way, and waits for somebody crossing it
      {
        const M = '__regress_crowd', L = roomLayout(spec, []), lv = _test.life.lives;
        const mid = roomNearFree(L, 0, 3.5), from = roomNearFree(L, 0, 1.2), to = roomNearFree(L, 0, 5.8);
        const still = { main: M, at: mid, seat: null, L }, me = { main: M, at: from, seat: null, L, next: 0 };
        lv.set('__still', still); lv.set('__me', me);
        try {
          const path = roomPath(_test.life.crowded(L, M, me), from, to);
          let near = Infinity;
          for (let i = 1; i < (path || []).length; i++) for (let s = 0; s <= 20; s++) {
            const a = path[i - 1], b = path[i], p = [a[0] + (b[0] - a[0]) * s / 20, a[1] + (b[1] - a[1]) * s / 20];
            near = Math.min(near, Math.hypot(p[0] - mid[0], p[1] - mid[1]));
          }
          check('a route goes round somebody stood in the way', !!path && near >= 0.3, `${near.toFixed(2)} ${JSON.stringify(path)}`);
          // now they're walking across it instead, right now: the route waits for them to pass
          lv.set('__still', { ...still, at: roomNearFree(L, -2.5, 3.5), route: { path: [roomNearFree(L, -2.5, 3.5), roomNearFree(L, 2.5, 3.5)], len: 5, t0: Date.now(), ms: 5 / 1.1 * 1000 }, job: { stand: roomNearFree(L, 2.5, 3.5) } });
          const went = _test.life.walk({ id: '__me' }, me, L, { kind: 'pace', stand: to }, M, Date.now());
          check('a route that meets a walker waits a beat for them', went && !me.route && me.next === Infinity, JSON.stringify({ went, route: !!me.route, next: me.next }));
          check('...and a trip to the bathroom does not', _test.life.walk({ id: '__me' }, me, L, { kind: 'bath', stand: to }, M, Date.now()) && !!me.route);
        } finally { me.walkTok = null; lv.delete('__still'); lv.delete('__me'); }
      }
      const L = roomLayout(spec, layRows([row('fridge', 'cold'), row('hob', 'hob')], spec).pieces), kinds = (f, want = null) => _test.life.jobsIn(L, free, want, f).map((j) => j.kind);
      check('a room at room temperature has nothing to do about it', !kinds(0).some((k) => ['warm', 'heater', 'cool', 'air'].includes(k)));
      check('a cold room gives them something to do about the cold, and a hot one about the heat', kinds(-0.6).includes('warm') && kinds(0.6).includes('cool') && kinds(0.6).includes('air'));
      check('sent to warm up, that is all they choose from', kinds(-0.6, 'chill').join() === 'warm', kinds(-0.6, 'chill').join());
    }
    await _test.life.settleIn(Z);
    const stood = _test.life.stageOf(npc, Z);
    check('a resident is somewhere in their flat when the Stage opens', !!stood && (Array.isArray(stood.at) || Number.isInteger(stood.seat)), JSON.stringify(stood));
    check('a visitor is left to the engine', !_test.life.stageOf(guest, Z));
    _test.viewers.set(Z, new Set(['__nobody__']));
    const life = _test.life.lives.get(N);
    _test.life.tvBy.set(Z, N); life.next = 999; _test.life.tvChanged(Z);
    check('a viewer joining does not get up the resident who put the set on', life.next === 999 && _test.life.tvOf(Z));
    _test.life.tvBy.delete(Z);
    _test.life.ritual({ npc, clip: 'snort' });
    const taking = _test.life.stageOf(npc, Z);
    check('a resident taking something stands and plays its clip', taking?.clip === 'snort' && !taking.posture, JSON.stringify(taking));
    _test.life.ritual({ npc, clip: null });
    check('and stops when the ritual ends', _test.life.stageOf(npc, Z)?.clip !== 'snort');
    // a moment on cue (npc.moment) rides on what the Stage sends, and an unknown move is refused
    check('a moment on cue is refused for a move the client has no clip for', !_test.life.moment({ npc, move: 'backflip' }));
    _test.life.moment({ npc, move: 'yawn', side: 'L', size: 9 });
    const mom = _test.life.stageOf(npc, Z)?.moment;
    check('a moment on cue is sent with them, its size held to 1..3', mom?.m === 'yawn.L3' && mom.t0 <= Date.now(), JSON.stringify(mom));
    life.next = 0;
    await _test.life.tick();
    const going = _test.life.stageOf(npc, Z);
    check('when one is due, a resident sets off on a route', going?.route?.path?.length >= 2 && going.route.ms > 0, JSON.stringify(going));
    {
      const spec = { w: 8, d: 10, h: 2.7 }, wall = { id: 'w', name: 'wall', object_type: 'furniture', flags: { conceal_brand: 'C', conceal_hides: 'l', look: { arche: 'surface', form: 'barwall' } } };
      const lab = (concealed) => ({ id: 'l', name: 'chem lab', object_type: 'container', flags: { conceal_hidden_by: 'w', ...(concealed ? { concealed: true } : {}) } });
      const shut = layRows([wall, lab(true)], spec).pieces, open = layRows([wall, lab(false)], spec).pieces;
      check('a sealed Cachet says nothing of what it hides', shut.length === 1 && !shut[0].turned && !JSON.stringify(shut).includes('chem lab'), JSON.stringify(shut));
      check('a turned Cachet shows the lab, with its bench and keypad to hand', open.length === 1 && open[0].form === 'chemwall' && roomLayout(spec, open).stations.map((s) => s.verb).join() === 'workspace,keypad', JSON.stringify(open));
    }
    check('a lie seat clashes with a sit seat on the same piece', seatsClash({ piece: 'a', lie: true }, { piece: 'a' }) && !seatsClash({ piece: 'a' }, { piece: 'a' }) && !seatsClash({ piece: 'a', lie: true }, { piece: 'b' }));
    const L = roomLayout(_test.specOf(Z), []);
    check('the route ends on free floor', !going?.route || roomFree(L, ...going.route.path.at(-1)), JSON.stringify(going?.route?.path));
    npc.posture = 'lying';
    check('asleep or lying, the engine has them again', !_test.life.stageOf(npc, Z));
  } finally {
    _test.viewers.delete(Z); _test.life.lives.delete(N); world.npcs.delete(N); world.npcs.delete(G); world.zones.delete(Z);
  }
}

// Somebody walking out of a room somebody has open, or into it, by an exit: noted as `gone` and `came` for the
// room's people, so the client walks them to the door instead of dropping them. A jump is never noted.
async function comings(check) {
  const A = '__roomstage_test_out_a__', B = '__roomstage_test_out_b__', C = '__roomstage_test_out_c__', N = '__roomstage_test_walker__', V = '__roomstage_test_viewer__';
  const mk = (id, exits) => ({ id, name: id, flags: {}, exits, players: new Set(), npcs: new Set(), enemies: new Set(), corpses: new Set() });
  world.zones.set(A, mk(A, { out: B })); world.zones.set(B, mk(B, { in: A })); world.zones.set(C, mk(C, {}));
  const had = _test.viewers.get(A);
  _test.viewers.set(A, new Set([V]));
  try {
    emit('npc.moved', { npc: { id: N }, from: A, to: B, dir: 'out' });
    const m = _test.movesOf(A);
    check('an NPC walking out of an open room is sent as gone, by the way they went', m?.gone?.length === 1 && m.gone[0].id === N && m.gone[0].to === B, JSON.stringify(m));
    check('and nothing is noted for a room nobody can see', !_test.movesOf(B));
    emit('npc.moved', { npc: { id: N }, from: B, to: A, dir: 'in' });
    const back = _test.movesOf(A);
    check('walking back in, they come by that doorway and are no longer going', back?.came?.[0]?.id === N && back.came[0].from === B && !back.gone.some((g) => g.id === N), JSON.stringify(back));
    emit('zone.entered', { actor: { id: '__roomstage_test_jumper__' }, zone: C, from: A });
    check('a jump with no exit between the rooms is not walked', !_test.movesOf(A)?.gone?.some((g) => g.id === '__roomstage_test_jumper__'));
  } finally {
    if (had) _test.viewers.set(A, had); else _test.viewers.delete(A);
    for (const z of [A, B, C]) world.zones.delete(z);
  }
}

// How full a container is drawn (fill.js): the level from a count and a weight, and a container view moving it,
// all in RAM. The furniture row is set straight into the cache and taken out again; nothing is written.
function fills(check) {
  check('an empty box is level 0, two things 1, five 2, nine 3', [0, 2, 5, 9].map((n) => fillLevel(n, 0, 60000)).join() === '0,1,2,3');
  check('one heavy thing filling most of a box is full', fillLevel(1, 50000, 60000) === 3);
  const ID = '__roomstage_fill_box__', had = _fillTest.tallies.get(ID);
  world.furniture.set(ID, { id: ID, zone_id: '__roomstage_fill_zone__', name: 'test fridge', object_type: 'container', flags: { container: 50000 } });
  try {
    const item = (n) => ({ item_id: 'x', quantity: n });
    const moved = noteView({ containerId: ID, usedWeight: 400, containerItems: [item(1), item(2)] });
    check('a box opened is counted, and its level moves', fillOf(ID) === 2 && moved.includes(ID), JSON.stringify({ fill: fillOf(ID), moved }));
    check('the same count again moves nothing', noteView({ containerId: ID, usedWeight: 400, containerItems: [item(3)] }).length === 0);
    noteView({ containerId: ID, usedWeight: 0, containerItems: [] });
    check('emptied, it is level 0', fillOf(ID) === 0);
    check('a view of something that is no furniture is left alone', noteView({ containerId: '__no_such_box__', usedWeight: 1, containerItems: [item(1)] }).length === 0);
  } finally { world.furniture.delete(ID); if (had) _fillTest.tallies.set(ID, had); else _fillTest.tallies.delete(ID); }
}

// The Pack (pack.js, client panels/room-pack.js): `roompack` answers what you carry and wear, and wears, takes off and
// drops by row id through the inventory's own functions; the paper doll draws what it answers.
async function packs(check, run, getPlayer) {
  const p = getPlayer(), SHIRT = 'item_basic_shirt', FOOD = 'item_anch_tiramisu', COLA = 'item_arcline_cola';
  const mine = async () => (await query('SELECT id, item_id, is_equipped FROM player_inventory WHERE player_id=$1 AND item_id = ANY($2) AND container_id IS NULL', [p.id, [SHIRT, FOOD, COLA]])).rows;
  let cola = null;
  try {
    await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id = ANY($2)', [p.id, [SHIRT, FOOD, COLA]]);
    for (const id of [SHIRT, FOOD, COLA]) await giveItemById(p.id, id, 1);
    delete p._carriedWeight;
    let r = await run('roompack');
    const row = (it) => r?.items?.find((x) => x.item === it);
    check('roompack answers the pack, with the look the doll is drawn from', r?.type === 'room_pack' && Array.isArray(r.items) && !!r.look && (r.sex === 'male' || r.sex === 'female') && r.capacity > 0, JSON.stringify(r)?.slice(0, 200));
    check('a garment says its slot and layer, and is not worn yet', row(SHIRT)?.slot === 'torso' && row(SHIRT)?.layer === 2 && !row(SHIRT)?.worn, JSON.stringify(row(SHIRT)));
    check('food is taken in first person, as Pockets took it', row(FOOD)?.take?.act === 'eat' && row(FOOD)?.take?.verb === 'eat', JSON.stringify(row(FOOD)));
    check('a can of cola is drunk from a can', row(COLA)?.take?.act === 'drink' && row(COLA)?.take?.hold === 'can', JSON.stringify(row(COLA)));
    const shirt = row(SHIRT)?.id;
    r = await run(`roompack wear ${shirt}`);
    check('roompack wear puts it on and says so', r?.type === 'room_pack' && row(SHIRT)?.worn === true && !!r.say && r.ok !== false, `${r?.say} ${JSON.stringify(row(SHIRT))}`);
    check('and the row is equipped in the table', (await mine()).find((x) => x.id === shirt)?.is_equipped === 1);
    const { dollSvg } = await import('../../client/shared/paper-doll.js');
    const svg = dollSvg(r);
    check('the paper doll draws what you wear, picked by its row', svg.includes(`data-id="${shirt}"`) && !/NaN|undefined/.test(svg));
    r = await run(`roompack off ${shirt}`);
    check('roompack off takes it off', !row(SHIRT)?.worn && (await mine()).find((x) => x.id === shirt)?.is_equipped === 0, r?.say);
    r = await run('roompack wear not-a-row');
    check('wearing a row that is not yours is refused, and still answers the pack', r?.type === 'room_pack' && r.ok === false, r?.say);
    cola = row(COLA)?.id;
    r = await run(`roompack drop ${cola} 1`);
    check('roompack drop leaves it on the floor', !row(COLA) && !(await mine()).some((x) => x.id === cola), r?.say);
    r = await run('roompack juggle');
    check('an op it has no use for is an error', r?.type === 'error');
  } finally {
    // ours, and the can we dropped (a whole row dropped keeps its id on the floor)
    await query('DELETE FROM player_inventory WHERE (player_id=$1 AND item_id = ANY($2)) OR id=$3', [p.id, [SHIRT, FOOD, COLA], cola]).catch(() => {});
    delete p._carriedWeight;
  }
}

// A respawn in the Vat Hall (docs/proposals/clone-facility-depths.md): the engine's `vat.emerging` picks the first free release
// vat (waiting for one when all are taken), stands the body just out of its front, and tells the room which vat and when (`room_vat`), so the Stage plays it.
async function vatArrivals(check, getPlayer) {
  const p = getPlayer(), Z = 'zone_start';
  const bays = getZoneFurniture(Z).filter((f) => f.flags?.look?.state === 'release').map((f) => f.id);
  if (!bays.length) { check('the Vat Hall has release vats to arrive in', false, 'none in zone_start'); return; }
  const sent = [], was = getBroadcast(), wasZone = p.current_zone;
  setBroadcast((z, msg, ex, to) => { if (to === p.id) sent.push(msg); return was?.(z, msg, ex, to); });
  try {
    p.current_zone = Z;
    const cue = async () => { for (let i = 0; i < 80 && !sent.some((m) => m.type === 'room_vat'); i++) await new Promise((res) => setTimeout(res, 25)); return sent.find((m) => m.type === 'room_vat'); };
    emit('vat.emerging', { actor: p, zone: Z, t0: 1234 });
    const a = await cue();
    check('a respawn in the Vat Hall cues its room with a release vat and the clock it started on', a?.zone === Z && a.who === p.id && bays.includes(a.piece) && a.t0 === 1234, JSON.stringify(a));
    const rv = sent.find((m) => m.type === 'room_view');
    check('and opens the room for the clone with `world`, so a desktop wakes in GLASS, not the Stage', rv?.world === true, JSON.stringify({ view: !!rv, world: rv?.world }));
    const w = _test.where.get(p.id);
    check('and stands the body in the room, just out of that vat', w?.zone === Z && Array.isArray(w.at) && w.at.every(Number.isFinite), JSON.stringify(w));
    sent.length = 0;
    emit('vat.emerging', { actor: p, zone: Z, t0: 1300 });
    const b = await cue();
    check('the next respawn comes down to the next release vat', !!b && bays.includes(b.piece) && (bays.length < 2 || b.piece !== a?.piece), JSON.stringify([a?.piece, b?.piece]));
  } finally {
    setBroadcast(was);
    p.current_zone = wasZone;
    _test.viewers.get(Z)?.delete(p.id);
    _test.where.delete(p.id);
  }
}

// A room's decor objects (decor-pieces.js): taken out of the decor as pieces, the owner's spot laid over the file's.
function decorMoves(check) {
  const Z = '__roomstage_test_decor__', decor = {
    art: [{ wall: 'left', at: 1, w: 0.8, h: 0.6, y: 1.6 }], signs: [{ wall: 'back', along: 0, y: 2, text: 'EXIT' }], standards: [{ at: [1, 2], k: 0.4 }],
    rubbish: [{ at: [0, 3], n: 5, r: [0.5, 0.4], seed: 2 }], hatstand: [[-1, 1]], columns: [[0, 2, 0.3]], walls: { kind: 'walnut' },
  };
  const was = _decorTest.MOVED.get(Z);
  try {
    _decorTest.MOVED.delete(Z);
    const { decor: kept, list } = decorOf(Z, decor), ps = decorPieces(list, true);
    check('decor: the objects come out as pieces and the finish stays', ps.length === 5 && ps.every((q) => isDecorId(q.id) && q.placed) && kept.columns.length === 1 && kept.walls.kind === 'walnut' && kept.art.length === 0, JSON.stringify(ps.map((q) => q.id)));
    const art = ps.find((q) => q.id === 'decor:art:0'), sign = ps.find((q) => q.id === 'decor:signs:0');
    check('decor: a wall object hangs where its entry says', art.form === 'walldecor' && art.spot.wall === 'left' && art.spot.along === 1 && sign.spot.wall === 'back' && sign.spot.along === 0);
    _decorTest.MOVED.set(Z, { 'art:0': { wall: 'right', along: -0.5 }, 'standards:0': { at: [-1, 3], turn: 0 } });
    const moved = decorOf(Z, decor).list;
    check('decor: an owner\'s spot is laid over the file\'s', moved.find((d) => d.key === 'art').entry.wall === 'right' && moved.find((d) => d.key === 'art').entry.at === -0.5 && moved.find((d) => d.key === 'standards').entry.at[0] === -1);
    const spec = { w: 4, d: 5, h: 2.6 }, rub = ps.find((q) => q.id === 'decor:rubbish:0'), hat = ps.find((q) => q.id === 'decor:hatstand:0');
    check('decor: rubbish lies flat (a piece stands on it) and a picture only hangs', rub.flat && fitsByHand(spec, [rub], hat, { at: [0, 3], turn: 0 }, { byHand: true }) && !fitsByHand(spec, [], art, { at: [0, 2], turn: 0 }, { byHand: true }) && fitsByHand(spec, [], art, { wall: 'left', along: 2 }, { byHand: true }));
    // staff taking one out: the entry goes, and a later entry's spot follows it down an index
    _decorTest.MOVED.set(Z, { 'art:0': { wall: 'left', along: 1 }, 'art:2': { wall: 'back', along: 2 } });
    const dropped = dropDecor(Z, { ...decor, art: [decor.art[0], decor.art[0], decor.art[0]] }, ['decor:art:1', 'decor:hatstand:0']);
    check('decor: staff remove an entry and the spots after it re-key', dropped.decor.art.length === 2 && !('hatstand' in dropped.decor) && dropped.decor.columns.length === 1 && dropped.moved['art:1']?.along === 2 && dropped.moved['art:0']?.along === 1 && !dropped.moved['art:2'], JSON.stringify(dropped.moved));
  } finally { if (was) _decorTest.MOVED.set(Z, was); else _decorTest.MOVED.delete(Z); }
}

export default async function regress({ run, check, getPlayer }) {
  fills(check);
  decorMoves(check);
  await vatArrivals(check, getPlayer);
  await residents(check);
  await comings(check);
  await packs(check, run, getPlayer);
  const flat = [...world.zones.values()].find((z) => z.flags?.is_apartment), probe = { id: '__room_avail' };
  _test.tellAvail({ ...probe, current_zone: flat?.id });
  check('the room button lights in a flat', _test.told.get(probe.id) === true, flat?.id);
  _test.tellAvail({ ...probe, current_zone: 'no_such_zone' });
  check('and goes dark where there is no Stage', _test.told.get(probe.id) === false);
  _test.told.delete(probe.id);
  for (const [id, want] of Object.entries(EXPECT)) {
    const it = getItem(id);
    if (!it) { check(`${id} exists`, false); continue; }
    check(`${it.name} is drawn as a ${want}`, archetypeOf(it.flags || {}, it.weight) === want, archetypeOf(it.flags || {}, it.weight));
  }

  // what a row's flags make it, for the rows a flat is fitted with
  check('a wardrobe is a wardrobe, not a fridge', archetypeOf({ container: 120000, wardrobe: true }, 0, 'container') === 'wardrobe');
  check('a shelf of a cabinet is not a second cabinet', !rowDrawn({ object_type: 'container', flags: { container: 20000, compartment_of: 'x' } }));
  check('a concealed piece is not drawn until it is found', !rowDrawn({ object_type: 'container', flags: { concealed: true } }));
  {
    const dd = { id: 'dd', name: 'dead mailbox', object_type: 'container', flags: { dead_drop: true, concealed: true, container: 2000, look: { arche: 'store', form: 'locker', cover: 'mailboxes' } } };
    check('an authored dead drop with a cover is drawn', rowDrawn(dd) && coverOf(dd) === 'mailboxes');
    check('a dead drop with no cover, or one a player placed, is not drawn', !rowDrawn({ ...dd, flags: { ...dd.flags, look: {} } }) && !rowDrawn({ ...dd, flags: { ...dd.flags, dead_drop_placed: true } }));
    const [p] = layRows([dd], FLAT_ROOM).pieces;
    check('a covered dead drop says nothing of the cache', p?.name === 'mailboxes' && p.container === false && p.verbs.length === 0 && !p.keypad);
  }
  check('a sink, a toilet and a shower each have a shape', ['sink', 'toilet', 'shower'].every((t) => archetypeOf({}, 0, t) === t && rowDrawn({ object_type: t, flags: {} })));
  check('a hob fixture is drawn and a bare fixture is not', rowDrawn({ object_type: 'fixture', flags: { stove_tier: 'mid' } }) && !rowDrawn({ object_type: 'fixture', flags: {} }));
  check('a freezer paired with a fridge is a column', formOf('cold', { preserves: 'frozen', paired_container: 'x' }) === 'column');

  const p = getPlayer();
  const APT = '__roomstage_test_apt__', PLAIN = '__roomstage_test_plain__', BATH = '__roomstage_test_bath__', VACANT = '__roomstage_test_vacant__', DWELLING = '__roomstage_test_dwelling__';
  const savedZone = p.current_zone, savedPosture = p.posture, savedOn = p.sittingOn;
  const mk = (id, flags) => world.zones.set(id, { id, name: id, flags, exits: {}, players: new Set(), npcs: new Set(), enemies: new Set(), corpses: new Set() });
  // a small room: no studio plan, so these checks read the plain wall-by-wall rules
  mk(APT, { is_apartment: true, room: [4, 5, 2.6] });
  mk(PLAIN, {});
  setApartmentCache(APT, { zone_id: APT, owner_id: p.id, owner_type: 'player' });
  try {
    p.current_zone = PLAIN;
    let r = await run('room');
    check('room refuses where there is no room to walk round', /no walking round/i.test(r?.message || ''), r?.message);

    // an `apartments` row only exists once a flat is let, so the flag is what makes it a flat
    mk(VACANT, { is_apartment: true });
    mk(DWELLING, { is_dwelling: true });
    check('a vacant flat has a Stage before anybody rents it', !!_test.specOf(VACANT));
    check('a dwelling that is not a flat needs its own flags.room', !_test.specOf(DWELLING), 'a bunkroom or a cistern is not a studio with a kitchen and a balcony');
    world.zones.delete(VACANT); world.zones.delete(DWELLING);
    const noStage = [...world.zones.values()].filter((z) => z.flags?.is_apartment && !_test.specOf(z.id)).map((z) => z.id);
    check('every flat in the world has a Stage', !noStage.length, noStage.slice(0, 5).join(' '));
    const crown = _test.specOf('zone_solenne_penthouse');
    // since the plates refit (solenne-plates.md) the penthouse is four floors: the bar on the first, the lounge
    // and the fire on the second
    check('the Solenne Penthouse has a Stage, with its spa behind it', crown?.w > 0 &&
       crown?.annex?.zone === 'zone_solenne_penthouse_bath', JSON.stringify(crown)?.slice(0, 200));
    const first = await _test.roomPieces('zone_solenne_penthouse', crown), floor1 = roomLayout(crown, first);
    const den = _test.specOf('zone_solenne_penthouse_2');
    const lounge = await _test.roomPieces('zone_solenne_penthouse_2', den), down = roomLayout(den, lounge);
    check('its lounge has no pit, since the bedroom is under it, and its bar and fire are on the floor', !den.pit && down.placed.some((x) => x.id === 'furn_penthouse_lounge' && !x.y0) && floor1.placed.some((x) => x.form === 'bar') && !floor1.placed.find((x) => x.form === 'bar')?.y0 && down.placed.find((x) => x.id === 'furn_penthouse_fireplace')?.form === 'hearth', JSON.stringify(down.placed.map((x) => [x.id, x.y0])).slice(0, 300));

    p.current_zone = APT;
    world.zones.get(APT).players.add(p.id);
    const spec = _test.specOf(APT);
    check('a flat has a Stage at its own size', spec?.w === 4 && spec?.d === 5 && spec?.h === 2.6 && !spec.plan, JSON.stringify(spec));
    const studio = roomSpecOf({}, true);
    check('a flat with no size of its own is a studio', studio?.w === FLAT_ROOM.w && !!studio.plan?.counter, JSON.stringify(studio?.plan));
    check("a studio's way in is clear and its kitchen behind the counter", studio.plan.lobby[3] === studio.d && studio.plan.kitchen[3] <= studio.plan.lobby[2]);
    check('a flat upstairs has a balcony, and one on the ground floor has none', !!roomSpecOf({}, true, { storey: 3 }).balcony && !roomSpecOf({}, true, { storey: 1 }).balcony);

    // furnish it the way a player would: carry four pieces in and place them
    for (const id of [TV, SOFA, FRIDGE, STOOL]) await giveItemById(p.id, id, 1);
    delete p._carriedWeight;
    for (const name of ['datavision', 'busted sofa', 'coldbox', 'barstool']) {
      r = await run(`place ${name}`);
      check(`place ${name}`, /set the .* down/i.test(r?.message || ''), r?.message);
    }
    // the stamp lands on the furniture.changed after place
    await new Promise((res) => setTimeout(res, 50));
    const rows = getZoneFurniture(APT).filter((f) => f.origin === 'player');
    check('every placed piece has its spot stamped on the row', rows.length === 4 && rows.every((f) => f.flags?.spot), JSON.stringify(rows.map((f) => [f.name, f.flags?.spot])));

    const view = await _test.viewPayload(p, APT, spec);
    check('room_view carries the spec, the pieces and the people', view.type === 'room_view' && view.pieces.length === 4 && view.people.some((x) => x.id === p.id), JSON.stringify(view).slice(0, 300));
    // the lights are on unless the grid is down there: a room with no power_zones row is lit as it always was
    check('room_view says the mains are on in a room nobody wired', view.power === 'on' && _test.powerOf(APT) === 'on', String(view.power));
    const again = await _test.viewPayload(p, APT, spec);
    check('a piece stays where it was stamped', JSON.stringify(again.pieces.map((x) => x.spot)) === JSON.stringify(view.pieces.map((x) => x.spot)));
    const tv = view.pieces.find((x) => x.arche === 'screen'), sofa = view.pieces.find((x) => x.arche === 'sofa');
    check('the screen hangs on a wall', !!tv?.spot?.wall, JSON.stringify(tv?.spot));

    // the layout the client will build: no two floor pieces overlap, the sofa faces the screen
    const L = roomLayout(spec, view.pieces);
    const fps = L.placed.filter((x) => !(x.arche === 'screen' && !x.crt)).map((x) => { const q = Math.round(((x.turn % 360) + 360) % 360 / 90) % 2; const hw = (q ? x.d : x.w) / 2, hd = (q ? x.w : x.d) / 2; return [x.u - hw, x.u + hw, x.v - hd, x.v + hd]; });
    let overlap = false;
    for (let i = 0; i < fps.length; i++) for (let j = i + 1; j < fps.length; j++) { const a = fps[i], b = fps[j]; if (a[0] < b[1] - 1e-6 && a[1] > b[0] + 1e-6 && a[2] < b[3] - 1e-6 && a[3] > b[2] + 1e-6) overlap = true; }
    check('no two pieces stand in each other', !overlap, JSON.stringify(fps));
    const sp = L.placed.find((x) => x.arche === 'sofa'), tp = L.placed.find((x) => x.arche === 'screen');
    const face = [Math.sin(sp.turn * Math.PI / 180), -Math.cos(sp.turn * Math.PI / 180)], toTv = [tp.u - sp.u, tp.v - sp.v];
    check('the sofa faces the screen', face[0] * toTv[0] + face[1] * toTv[1] > 0.5 * Math.hypot(...toTv), JSON.stringify({ sofa: sofa?.spot, tv: tv?.spot }));
    check('the sofa gives seats to sit in and one to lie on', L.seats.filter((s) => s.piece === sp.id && !s.lie).length >= 2 && L.seats.some((s) => s.piece === sp.id && s.lie));
    check('the fridge is a station that opens it', L.stations.some((st) => st.verb === 'open' && /coldbox/i.test(st.target)));
    check('the middle of the room is free to stand in', roomFree(L, 0, spec.d / 2) || roomFree(L, 0.6, spec.d * 0.65));
    check('a spot resolves inside the room', L.placed.every((x) => Math.abs(x.u) <= spec.w / 2 && x.v >= 0 && x.v <= spec.d));
    check('a sofa is longer than a stool is wide', dimsOf('sofa', 20000)[0] > dimsOf('seat', 3000)[0]);

    // room opens it; the position relay clamps to the room and records the seat
    r = await run('room');
    check('room opens the Stage in a flat', r?.type === 'noop' && _test.viewers.get(APT)?.has(p.id), JSON.stringify(r));
    emit('room.pos', { playerId: p.id, at: [99, -4], yaw: 1.2, seat: 2 });
    const w = _test.where.get(p.id);
    check('a settled position is clamped into the room', w?.at[0] === 2 && w?.at[1] === 0 && w?.seat === 2, JSON.stringify(w));
    await new Promise((q) => setTimeout(q, 160));   // past the relay's own rate limit
    emit('room.pos', { playerId: p.id, zone: 'zone_some_other_room', at: [0, 1], yaw: 0, seat: null });
    check("a position measured in another room isn't taken for this one", _test.where.get(p.id)?.at[0] === 2);
    await new Promise((q) => setTimeout(q, 160));
    emit('room.pos', { playerId: p.id, zone: APT, at: [0.5, 1], yaw: 0, seat: null });
    check('and one measured in this room is', _test.where.get(p.id)?.at[0] === 0.5 && _test.peopleIn(APT, []).find((x) => x.id === p.id)?.at?.[1] === 1);

    // a jump: to everybody else with the room open and nobody outside it, their body stood where they left the floor
    {
      const pal = 'regress_room_pal', got = [], was = getBroadcast(), wait = () => new Promise((q) => setTimeout(q, 260));
      setBroadcast((z, m, ex, to) => { if (m?.type === 'foot_jump') got.push({ to, m }); else return was?.(z, m, ex, to); });
      _test.viewers.get(APT).add(pal);
      try {
        emit('foot.jump', { playerId: p.id, zone: APT, at: [-99, 2], yaw: 1, lead: 'R' });
        check('a jump in a room goes to the others in it, inside the walls', got.length === 1 && got[0].to === pal && got[0].m.who === p.id && got[0].m.zone === APT && got[0].m.at[0] === -2 && got[0].m.lead === 'R', JSON.stringify(got));
        check('and they\'re where they jumped from', _test.where.get(p.id)?.at[0] === -2 && _test.where.get(p.id)?.seat === null, JSON.stringify(_test.where.get(p.id)));
        got.length = 0; emit('foot.jump', { playerId: p.id, zone: APT, at: [0, 2] }); check('two at once are one', !got.length); await wait();
        emit('foot.jump', { playerId: p.id, zone: 'zone_some_other_room', at: [0, 2] }); emit('foot.jump', { playerId: p.id, zone: APT, at: 'here' }); emit('foot.jump', { playerId: p.id, zone: null, x: 0, y: 0 });
        check('nor one in a room you\'re not in, or with no place, or on the street', !got.length, JSON.stringify(got));
        p.posture = 'sitting'; emit('foot.jump', { playerId: p.id, zone: APT, at: [0, 2] }); p.posture = 'standing'; check('nor sat down', !got.length);
        emit('foot.jump', { playerId: p.id, zone: APT, at: [0.5, 1] }); check('and the next one goes', got.length === 1);
      } finally { setBroadcast(was); _test.viewers.get(APT)?.delete(pal); }
    }

    // what they're doing with their hands (acts.js): a beat of their ritual, relayed to the room; a dose from the
    // log plays its route; an act that isn't one is refused
    {
      _test.acts.forget(p.id);
      emit('room.act', { playerId: p.id, act: 'drink', hold: 'can' });
      const me = _test.peopleIn(APT, []).find((x) => x.id === p.id);
      check("a ritual's beat shows the player drinking from a can", me?.act === 'drink' && me.hold === 'can' && me.beat === 1, JSON.stringify(me));
      _test.acts.forget(p.id);
      emit('room.act', { playerId: p.id, act: 'juggle', hold: 'can' });
      check('an act the room has no clip for is refused', !_test.acts.of(p.id));
      _test.acts.fromDose({ player: p, drug: { flags: { taken: 'inject' } } });
      check('a dose typed in the log plays its route', _test.acts.of(p.id)?.act === 'inject' && _test.acts.of(p.id)?.hold === 'syringe', JSON.stringify(_test.acts.of(p.id)));
      _test.acts.forget(p.id);
      check('pockets: food is eaten, a hydrating can is drunk, a drug goes by its route', ritualOf({ name: 'Bread roll', tags: { restore_hunger: 4 } }, 'x')?.act === 'eat'
        && ritualOf({ name: 'Can of cola', tags: { hydrating: 2 } }, 'y')?.hold === 'can' && actOfDrug({ flags: { taken: 'snort' } }) === 'snort' && actOfDrug({ flags: { alcoholic: true } }) === 'drink');
      check('pockets: a frank is held as a hot dog and a burger as a burger, the rest as a roll', ritualOf({ name: 'Widowmaker', tags: { restore_hunger: 26 } }, 'w')?.hold === 'hotdog'
        && ritualOf({ name: 'grandstand burger', tags: { restore_hunger: 22 } }, 'b')?.hold === 'burger' && ritualOf({ name: 'Bread roll', tags: { restore_hunger: 4 } }, 'x')?.hold === 'food');
    }

    // an en-suite: the zone `in` reaches, whose `out` comes back and whose parent is the flat, is drawn
    // on the flat's Stage, and going through its door doesn't close it
    {
      const here = [], was = getBroadcast();
      mk(BATH, {});
      world.zones.get(BATH).parent_zone = APT;
      world.zones.get(BATH).exits = { out: APT };
      world.zones.get(BATH).description = 'A bathroom.'; world.zones.get(APT).description = 'A flat.';
      world.zones.get(APT).exits = { in: BATH, south: PLAIN };
      check('annexOf finds the en-suite and mainOf the flat from it', _test.annexOf(APT)?.id === BATH && _test.mainOf(BATH) === APT && _test.mainOf(APT) === APT);
      check('a lift behind an in exit is not an en-suite', (() => { world.zones.get(BATH).parent_zone = PLAIN; const no = !_test.annexOf(APT); world.zones.get(BATH).parent_zone = APT; return no; })());
      const s2 = _test.specOf(APT);
      check('a flat with an en-suite says so in its spec', s2?.annex?.zone === BATH && s2.annex.u[1] <= s2.door[0], JSON.stringify(s2?.annex));
      const made = await insertFurniture({ id: '__roomstage_test_toilet__', zone_id: BATH, name: 'test pan', description: 'A test pan.', object_type: 'toilet', flags: {} });
      const all = await _test.roomPieces(APT, s2);
      const pan = all.find((x) => x.id === '__roomstage_test_toilet__');
      check("the en-suite's pieces come with the flat's, marked", pan?.annex === true && pan.arche === 'toilet', JSON.stringify(pan));
      check('a toilet offers what the bodily plugin can do with it', ['pee', 'poop', 'flush'].every((v) => pan?.acts?.some((x) => x.verb === v)), JSON.stringify(pan?.acts));
      const L2 = roomLayout(s2, all), door = (s2.annex.door[0] + s2.annex.door[1]) / 2;
      check('you can stand in the doorway to it, and in it', roomFree(L2, door, s2.d + 0.07) && roomFree(L2, door, L2.annex.v0 + 0.5));
      setBroadcast((z, msg, ex, to) => { if (to === p.id) here.push(msg); return was?.(z, msg, ex, to); });
      try {
        // the real verbs, through the real movement code
        r = await run('in');
        await new Promise((res) => setTimeout(res, 20));
        check('in walks into the en-suite', p.current_zone === BATH, p.current_zone);
        check('going through the door keeps the Stage open', _test.viewers.get(APT)?.has(p.id));
        check('and says which side you are on', here.some((m) => m.type === 'room_here' && m.here === BATH), JSON.stringify(here.map((m) => m.type)));
        r = await run('room');
        check('room opens from the en-suite too', r?.type === 'noop' && _test.viewers.get(APT)?.has(p.id), JSON.stringify(r));
        // a second step is paced, so it lands a beat later
        r = await run('out');
        for (let i = 0; i < 80 && p.current_zone !== APT; i++) await new Promise((res) => setTimeout(res, 50));
        check('and out walks back, with the Stage still open', p.current_zone === APT && _test.viewers.get(APT)?.has(p.id), p.current_zone);
      } finally {
        setBroadcast(was);
        if (made) await deleteFurniture(made.id ?? '__roomstage_test_toilet__').catch(() => {});
        world.zones.get(APT).exits = {};
        world.zones.delete(BATH);
      }
    }

    // a building's rooms are one walk (docs/proposals/building-stage.md): a doorway is the ordinary
    // `move <dir>`, the Stage stays open through it, and a door that won't let you through sends nothing
    {
      const MAP = '__roomstage_test_bmap__', T = '__roomstage_test_btile__', H1 = '__roomstage_test_b1__', H2 = '__roomstage_test_b2__', H3 = '__roomstage_test_b3__';
      const room = { w: 5, d: 4, h: 3, studio: false, balcony: false };
      const mkb = (id, map, flags, exits) => world.zones.set(id, { id, name: id, description: `Room ${id}.`, map_id: map, flags, exits, players: new Set(), npcs: new Set(), enemies: new Set(), corpses: new Set() });
      mkb(T, 'map_world', {}, { north: H1 });
      mkb(H1, MAP, { room }, { south: T, north: H2 });
      mkb(H2, MAP, { room }, { south: H1, north: H3 });
      mkb(H3, MAP, { room }, { south: H2 });
      world.maps.set(MAP, { id: MAP, name: 'Test Block', parent_zone_id: T, entry_zone_id: H1 });
      const sent = [], was = getBroadcast(), savedZone2 = p.current_zone;
      let shut = false;
      registerMoveGate(({ to }) => (shut && to?.id === H3 ? { block: true, message: 'The door to the back is locked.' } : undefined), 'roomstage-regress');
      setBroadcast((z, msg, ex, to) => { if (to === p.id) sent.push(msg); return was?.(z, msg, ex, to); });
      const walkTo = async (dir, want) => { await run(dir); for (let i = 0; i < 80 && p.current_zone !== want; i++) await new Promise((res) => setTimeout(res, 50)); };
      // a piece in the first room and somebody in the last, seen from the middle one
      const NB = '__roomstage_test_bnpc__', PIECE = '__roomstage_test_bpiece__';
      world.npcs.set(NB, { id: NB, name: 'Test Neighbour', zone_id: H3, flags: {}, posture: 'standing' });
      world.zones.get(H3).npcs.add(NB);
      let made = null;
      try {
        made = await insertFurniture({ id: PIECE, zone_id: H1, name: 'test pan next door', description: 'A test pan.', object_type: 'toilet', flags: {} });
        _test.clearBuildings();
        const bld = _test.buildingOfRoom(H2);
        check('a building whose entry has a Stage is one walk', bld?.b.walk.length === 3 && _test.buildingOfRoom(H1) === bld && !bld.plan.problems.length, JSON.stringify(bld?.b.walk));
        // somebody's copy of an instanced room, a void room or a dream comes and goes without planning the world again
        registerTransientZone({ id: '__roomstage_test_copy__', name: 'Copy', map_id: MAP, flags: { room }, exits: { south: H3 } });
        const withCopy = _test.buildingOfRoom(H2);
        removeTransientZone('__roomstage_test_copy__');
        check('a transient room leaves the building plans standing', withCopy === bld && _test.buildingOfRoom(H2) === bld);
        // a room's layout is kept until something in it changes
        {
          const lay = () => _test.layKept(H1, _test.specOf(H1)), spots = (l) => l.stamps.map((s) => s.id || s);
          await _test.roomPieces(H1, _test.specOf(H1), { stamp: true });
          const one = lay(), two = lay();
          check("an unchanged room's layout is kept, not worked out again", one === two && !spots(one).length, JSON.stringify(one.stamps));
          await updateFurniture(PIECE, { name: 'test pan next door, moved' });
          check('and a change to a piece in it lays it out again', lay() !== one);
        }
        const v2 = await _test.viewPayload(p, H2, _test.specOf(H2));
        const ops = v2.spec.openings || [];
        check('a middle room carries both its doorways, each with the way through', ops.filter((o) => o.kind === 'door').map((o) => o.dir).sort().join() === 'north,south' && v2.building?.id === MAP, JSON.stringify(ops));
        check('a doorway in the window wall takes the window', v2.spec.windowless === true, JSON.stringify(v2.spec.windows));
        const nb = Object.fromEntries((v2.building?.neighbours || []).map((n) => [n.zone, n.spec]));
        check('the rooms either side come with it, placed across a wall from it', Object.keys(nb).length === 2 && nb[H1]?.at?.join() === '0,-4.28' && nb[H3]?.at?.join() === '0,4.28' && nb[H1].face === 0 && nb[H1].floor === 0 && nb[H3].openings?.some((o) => o.to === H2), JSON.stringify(v2.building?.neighbours?.map((n) => [n.zone, n.spec.at, n.spec.face])));
        const nx = Object.fromEntries((v2.building?.neighbours || []).map((n) => [n.zone, n]));
        check('the room next door goes as its spec alone, no pieces or people (GLASS has the building)', !!nx[H1]?.spec && !nx[H1].pieces && !nx[H3]?.people, JSON.stringify(Object.keys(nx[H1] || {})));
        check('a room next door is somebody in the middle one\'s business', _test.nextDoor(H2).sort().join() === [H1, H3].sort().join() && _test.nextDoor(H1).join() === H2);
        {
          // a piece laid out by the rules keeps out of a doorway: every rule-placed piece in a room with one
          const s1 = _test.stageSpec(H1), L1 = roomLayout(s1, await _test.roomPieces(H1, s1));
          check('stageSpec is the room with its doorways', _test.stageSpec(H2).openings?.length === 2 && !_test.specOf(H2).openings);
          const door1 = s1.openings.find((o) => o.to === H2);
          check('nothing in the room next door stands in its doorway', door1?.wall === 'front' && L1.placed.length && L1.placed.every((x) => !(x.v < 1.2 && x.u > door1.a - 0.3 && x.u < door1.b + 0.3)), JSON.stringify({ door1, at: L1.placed.map((x) => [x.u, x.v]) }));
        }
        const L = roomLayout(v2.spec, []), north = ops.find((o) => o.dir === 'north'), mid = (north.a + north.b) / 2;
        const past = north.wall === 'front' ? [mid, -0.3] : north.wall === 'back' ? [mid, v2.spec.d + 0.3] : north.wall === 'left' ? [-v2.spec.w / 2 - 0.3, mid] : [v2.spec.w / 2 + 0.3, mid];
        check('you can walk into a doorway, and past its wall is through it', roomFree(L, ...past) && openingCrossed(L, past)?.dir === 'north', JSON.stringify({ north, past }));
        check('just inside the doorway is in the room and not through it', (() => { const s = openingInside(L, north); return roomFree(L, ...s.at) && !openingCrossed(L, s.at); })());

        world.zones.get(p.current_zone)?.players.delete(p.id);
        p.current_zone = H1; world.zones.get(H1).players.add(p.id);
        let r = await run('room');
        check('room opens the Stage in a building\'s entry', r?.type === 'noop' && _test.viewers.get(H1)?.has(p.id), JSON.stringify(r));
        await new Promise((res) => setTimeout(res, 30));
        // the room button on a desktop is the way into the 3-D world (`room world`): the street view at the building's door
        // first (plugins/freelook answers roomstage.worldin), then the room's view, flagged for the street view to take it
        {
          const ST = '__roomstage_test_bstreet__', heard = [], hear = (e) => heard.push(e);
          mkb(ST, 'map_world', {}, { north: T }); world.zones.get(T).exits.south = ST;
          on('roomstage.worldin', hear);
          try {
            sent.length = 0;
            const rw = await run('room world');
            await new Promise((res) => setTimeout(res, 30));
            const wv = sent.find((m) => m.type === 'room_view' && m.zone === H1);
            check('the room button on a desktop opens the 3-D world at the building\'s door, then the room for it to take', rw?.type === 'noop' && heard.length === 1 && heard[0].zone === ST && heard[0].facade === T && wv?.world === true && _test.viewers.get(H1)?.has(p.id), JSON.stringify({ rw, heard: heard.map((h) => [h.zone, h.facade]), world: wv?.world }));
            sent.length = 0;
            await run('room');
            await new Promise((res) => setTimeout(res, 30));
            check('and plain `room` (a phone) still opens the Stage, unflagged', !sent.find((m) => m.type === 'room_view')?.world);
          } finally { off('roomstage.worldin', hear); delete world.zones.get(T).exits.south; world.zones.delete(ST); }
        }
        sent.length = 0;
        await walkTo('north', H2);
        await new Promise((res) => setTimeout(res, 30));
        const next = sent.find((m) => m.type === 'room_view');
        // nothing is sent ahead: GLASS loads a building's rooms itself (room_ahead was the Room Stage's, gone 2026-12-08)
        check('no room is sent ahead of the doorway', !sent.some((m) => m.type === 'room_ahead'));
        check('walking through the doorway moves you into the next room', p.current_zone === H2, p.current_zone);
        check('and the Stage stays open there, standing you in the doorway you came through', _test.viewers.get(H2)?.has(p.id) && !_test.viewers.get(H1)?.has(p.id) && next?.zone === H2 && next.via === H1 && !sent.some((m) => m.type === 'room_close'), JSON.stringify(sent.map((m) => [m.type, m.zone, m.via])));
        shut = true; sent.length = 0;
        await walkTo('north', H3);
        check('a door that won\'t open leaves you where you were', p.current_zone === H2, p.current_zone);
        check('and sends no new room and closes nothing, so the client puts you back', _test.viewers.get(H2)?.has(p.id) && !sent.some((m) => m.type === 'room_view' || m.type === 'room_close'), JSON.stringify(sent.map((m) => m.type)));
        // from the middle room you see into both: a piece moved next door is sent to you
        check('somebody next door to a room sees into it', _test.watchersOf(H1).has(p.id) && _test.watchersOf(H3).has(p.id));
        sent.length = 0;
        emit('furniture.changed', { zoneId: H1, id: PIECE });
        for (let i = 0; i < 40 && !sent.some((m) => m.type === 'room_piece'); i++) await new Promise((res) => setTimeout(res, 25));
        check('a piece changed next door is sent to you, for that room', sent.some((m) => m.type === 'room_piece' && m.zone === H1 && m.piece?.id === PIECE), JSON.stringify(sent.map((m) => [m.type, m.zone])));
        // a lock on a doorway (docs/proposals/room-hololock.md): the room's view says how it stands for you, a hand
        // on it is sent at once, and a lock that changed with no event is caught by the sweep
        {
          const DOOR = '__roomstage_test_bdoor__', staff = ['admin', 'dev'].includes(p.role);
          const locksSent = async () => { for (let i = 0; i < 40 && !sent.some((m) => m.type === 'room_locks'); i++) await new Promise((res) => setTimeout(res, 25)); return sent.find((m) => m.type === 'room_locks'); };
          setDoorCache(DOOR, { id: DOOR, zone_id: H2, exit_dir: 'south', target_zone: H1, name: 'test door', hp: 10, max_hp: 10, is_open: 0, lock_state: 'locked', tags: { 'lock:hololock': { canHack: true, difficulty: 5 } } });
          try {
            const lv = await _test.viewPayload(p, H2, _test.specOf(H2)), k = lv.locks?.find((x) => x.to === H1);
            check('a room view says which doorways are locked, and how each stands for you', lv.locks?.length === 1 && k?.dir === 'south' && k.door === DOOR && k.locked === true && k.open === false && k.lock === true && k.pass === false && k.hack === true && k.yours === staff, JSON.stringify(lv.locks));
            check('a room sent ahead goes without its locks', !(await _test.viewPayload(p, H2, _test.specOf(H2), { stamp: false, locks: false })).locks);
            sent.length = 0;
            world.doors.get(DOOR).lock_state = 'unlocked';
            emit('door.sfx', { door: world.doors.get(DOOR), zoneId: H2, actorId: p.id, cue: 'unlock' });
            const gave = await locksSent();
            check('a lock worked by hand is sent to whoever has the room open', gave?.zone === H2 && gave.locks?.[0]?.locked === false && gave.locks[0].pass === true, JSON.stringify(gave));
            // a door is shut until somebody opens it, and the Stage is told when one does
            check('an unlocked door is still shut', gave?.locks?.[0]?.open === false, JSON.stringify(gave));
            sent.length = 0;
            world.doors.get(DOOR).is_open = 1;
            emit('door.sfx', { door: world.doors.get(DOOR), zoneId: H2, actorId: p.id, cue: 'open' });
            const opened = await locksSent();
            check('a door somebody opened is sent as standing open', opened?.locks?.[0]?.open === true, JSON.stringify(opened));
            world.doors.get(DOOR).is_open = 0;
            {
              // a door with no lock on it is a door all the same; an archway with no door row isn't in the list
              const tags = world.doors.get(DOOR).tags;
              world.doors.get(DOOR).tags = {}; world.doors.get(DOOR).lock_state = 'unlocked';
              const plain = (await _test.locksOf(p, H2, _test.stageSpec(H2)))[0];
              check('a door with no lock is sent too, shut, with nothing to unlock', plain?.lock === false && plain.open === false && plain.locked === false && plain.pass === true, JSON.stringify(plain));
              world.doors.get(DOOR).tags = tags;
            }
            sent.length = 0;
            world.doors.get(DOOR).lock_state = 'locked';
            _test.lockSweep();
            const took = await locksSent();
            check('and one that changed with no hand on it is caught by the sweep', took?.locks?.[0]?.locked === true && took.locks[0].pass === false, JSON.stringify(took));
            sent.length = 0;
            _test.lockSweep();
            await new Promise((res) => setTimeout(res, 80));
            check('which sends nothing when no lock has changed', !sent.some((m) => m.type === 'room_locks'), JSON.stringify(sent.map((m) => m.type)));
          } finally { deleteDoorCache(DOOR); }
        }
      } finally {
        shut = false;
        if (made) await deleteFurniture(made.id ?? PIECE).catch(() => {});
        world.npcs.delete(NB);
        setBroadcast(was);
        for (const id of [H1, H2, H3]) { world.zones.get(id)?.players.delete(p.id); _test.viewers.delete(id); world.zones.delete(id); }
        world.zones.delete(T); world.maps.delete(MAP); _test.clearBuildings();
        p.current_zone = savedZone2; world.zones.get(savedZone2)?.players.add(p.id);
      }
    }

    // a stairs door (`flags.room.stairwell`): the ways up and down with no flight, one door on the wall for both, a real
    // lock on one of them sent with the room, and a cellar with no 3-D that shuts the view and opens it again at the door
    {
      const MAP = '__roomstage_test_wmap__', T = '__roomstage_test_wtile__', S0 = '__roomstage_test_w0__', S1 = '__roomstage_test_w1__', S2 = '__roomstage_test_w2__', DOOR = '__roomstage_test_wdoor__';
      const mkw = (id, map, flags, exits) => world.zones.set(id, { id, name: id === S0 ? 'Test House: Cellar' : id, description: `Room ${id}.`, map_id: map, flags, exits, players: new Set(), npcs: new Set(), enemies: new Set(), corpses: new Set() });
      const sw = { wall: 'left', at: 5 }, base = { w: 6, d: 8, h: 3, studio: false, balcony: false };
      mkw(T, 'map_world', {}, { north: S1 });
      mkw(S0, MAP, {}, { up: S1 });
      mkw(S1, MAP, { room: { ...base, face: 0, stairwell: sw } }, { south: T, up: S2, down: S0 });
      mkw(S2, MAP, { room: { ...base, stairwell: sw } }, { down: S1 });
      world.maps.set(MAP, { id: MAP, name: 'Test Stairwell', parent_zone_id: T, entry_zone_id: S1 });
      const sent = [], was = getBroadcast(), saved = p.current_zone, rung = p.displayRung, heard = [], hear = (e) => heard.push(e);
      setBroadcast((z, msg, ex, to) => { if (to === p.id) sent.push(msg); return was?.(z, msg, ex, to); });
      on('roomstage.textroom', hear);
      const goes = async (dir, zone) => { sent.length = 0; await run(dir); for (let i = 0; i < 80 && p.current_zone !== zone; i++) await new Promise((res) => setTimeout(res, 50)); await new Promise((res) => setTimeout(res, 80)); };
      try {
        _test.clearBuildings(); p.displayRung = 'visual';
        const v = await _test.viewPayload(p, S1, _test.specOf(S1)), ops = (v.spec.openings || []).filter((o) => o.kind === 'stairwell');
        check('a stairs door has both ways behind it, on the one stretch of wall, with where each goes', ops.length === 2 && ops.every((o) => o.wall === 'left' && o.a === ops[0].a && o.b === ops[0].b) && ops.find((o) => o.dir === 'up')?.to === S2 && ops.find((o) => o.dir === 'down')?.name === 'Cellar', JSON.stringify(ops));
        check('with no lock on either way it needs no reader', !v.locks, JSON.stringify(v.locks));
        setDoorCache(DOOR, { id: DOOR, zone_id: S1, exit_dir: 'down', target_zone: S0, name: 'cellar door', hp: 10, max_hp: 10, is_open: 0, lock_state: 'locked', tags: { 'lock:hololock': { canHack: true, difficulty: 5 } } });
        const lk = (await _test.viewPayload(p, S1, _test.specOf(S1))).locks || [];
        check('a real lock on a way goes with the room, marked as the stairs door\'s, to hack or open', lk.length === 1 && lk[0].stairs === true && lk[0].dir === 'down' && lk[0].to === S0 && lk[0].locked && lk[0].hack && lk[0].pass === false, JSON.stringify(lk));
        deleteDoorCache(DOOR);
        world.zones.get(p.current_zone)?.players.delete(p.id);
        p.current_zone = S1; world.zones.get(S1).players.add(p.id);
        await run('room');
        await goes('up', S2);
        const up = sent.find((m) => m.type === 'room_view');
        check('up through it the view stays open on the next floor, told the way you came', p.current_zone === S2 && up?.zone === S2 && up.via === S1 && !sent.some((m) => m.type === 'room_close'), JSON.stringify(sent.map((m) => [m.type, m.zone, m.via])));
        await goes('down', S1);
        await goes('down', S0);
        check('down into a cellar with no 3-D the view is shut, not left in the room above', p.current_zone === S0 && heard.length === 1 && heard[0].from === S1 && sent.some((m) => m.type === 'freelook_close'), JSON.stringify([heard.length, sent.map((m) => m.type)]));
        await goes('up', S1);
        const back = sent.find((m) => m.type === 'room_view');
        check('and back up it opens again, at the stairs door you came through', p.current_zone === S1 && back?.zone === S1 && back.via === S0, JSON.stringify(sent.map((m) => [m.type, m.zone, m.via])));
      } finally {
        off('roomstage.textroom', hear); deleteDoorCache(DOOR); setBroadcast(was); p.displayRung = rung;
        for (const id of [S0, S1, S2]) { world.zones.get(id)?.players.delete(p.id); _test.viewers.delete(id); world.zones.delete(id); }
        world.zones.delete(T); world.maps.delete(MAP); _test.clearBuildings();
        p.current_zone = saved; world.zones.get(saved)?.players.add(p.id);
      }
    }

    // a stairs door into ANOTHER building (Blackdamp's listening hall and the Mast House over it): the opening says where it
    // goes, and going through it the view goes with you
    {
      const MA = '__roomstage_test_lmapa__', MB = '__roomstage_test_lmapb__', TA = '__roomstage_test_ltilea__', TB = '__roomstage_test_ltileb__', A = '__roomstage_test_la__', B = '__roomstage_test_lb__';
      const mkl = (id, map, flags, exits) => world.zones.set(id, { id, name: id === B ? 'Test Shed: Loft' : id, description: `Room ${id}.`, map_id: map, flags, exits, players: new Set(), npcs: new Set(), enemies: new Set(), corpses: new Set() });
      const base = { w: 6, d: 8, h: 3, face: 0, studio: false, balcony: false, doors: { south: 0 }, stairwell: { wall: 'left', at: 5 } };   // (a building of one room is walked once it says where its door is)
      mkl(TA, 'map_world', {}, { north: A }); mkl(TB, 'map_world', {}, { north: B });
      mkl(A, MA, { room: base }, { south: TA, up: B }); mkl(B, MB, { room: base }, { south: TB, down: A });
      world.maps.set(MA, { id: MA, name: 'Test House', parent_zone_id: TA, entry_zone_id: A }); world.maps.set(MB, { id: MB, name: 'Test Shed', parent_zone_id: TB, entry_zone_id: B });
      const sent = [], was = getBroadcast(), saved = p.current_zone, rung = p.displayRung;
      setBroadcast((z, msg, ex, to) => { if (to === p.id) sent.push(msg); return was?.(z, msg, ex, to); });
      try {
        _test.clearBuildings(); p.displayRung = 'visual';
        const o = ((await _test.viewPayload(p, A, _test.specOf(A))).spec.openings || []).filter((q) => q.kind === 'stairwell');
        check('a stairs door into another building is there, and says where it goes', o.length === 1 && o[0].dir === 'up' && o[0].to === B && /Loft/.test(o[0].name || ''), JSON.stringify(o));
        world.zones.get(p.current_zone)?.players.delete(p.id);
        p.current_zone = A; world.zones.get(A).players.add(p.id);
        await run('room'); sent.length = 0; await run('up');
        for (let i = 0; i < 80 && p.current_zone !== B; i++) await new Promise((res) => setTimeout(res, 50));
        await new Promise((res) => setTimeout(res, 80));
        const v = sent.find((m) => m.type === 'room_view');
        check('and through it the view opens on the other building\'s room', p.current_zone === B && v?.zone === B && v.via === A && !sent.some((m) => m.type === 'room_close'), JSON.stringify(sent.map((m) => [m.type, m.zone, m.via])));
      } finally {
        setBroadcast(was); p.displayRung = rung;
        for (const id of [A, B]) { world.zones.get(id)?.players.delete(p.id); _test.viewers.delete(id); world.zones.delete(id); }
        for (const id of [TA, TB]) world.zones.delete(id);
        for (const id of [MA, MB]) world.maps.delete(id);
        _test.clearBuildings(); p.current_zone = saved; world.zones.get(saved)?.players.add(p.id);
      }
    }

    // a flight of stairs between two floors (docs/proposals/building-stage.md "Stairs"): both rooms get it, each sees
    // the other through the well, and going up it is the ordinary `up`, with the Stage kept open
    {
      const MAP = '__roomstage_test_smap__', T = '__roomstage_test_stile__', S1 = '__roomstage_test_s1__', S2 = '__roomstage_test_s2__';
      const mks = (id, map, flags, exits) => world.zones.set(id, { id, name: id, description: `Room ${id}.`, map_id: map, flags, exits, players: new Set(), npcs: new Set(), enemies: new Set(), corpses: new Set() });
      mks(T, 'map_world', {}, { north: S1 });
      mks(S1, MAP, { room: { w: 6, d: 8, h: 3, face: 0, studio: false, balcony: false, stair: { at: [-2, 7.4], climb: 'front', w: 1 } } }, { south: T, up: S2 });
      mks(S2, MAP, { room: { w: 6, d: 8, h: 2.6, studio: false, balcony: false, doors: { down: [-2, 2.4] } } }, { down: S1 });
      world.maps.set(MAP, { id: MAP, name: 'Test Stairs', parent_zone_id: T, entry_zone_id: S1 });
      const sent = [], was = getBroadcast(), saved = p.current_zone;
      setBroadcast((z, msg, ex, to) => { if (to === p.id) sent.push(msg); return was?.(z, msg, ex, to); });
      try {
        _test.clearBuildings();
        const bld = _test.buildingOfRoom(S1);
        check('two floors joined by a flight are one walk, planned clean', bld?.b.walk.length === 2 && !bld.plan.problems.length && bld.plan.doors.some((d) => d.flight), JSON.stringify(bld?.plan.problems));
        const v1 = await _test.viewPayload(p, S1, _test.specOf(S1)), up = (v1.spec.openings || []).find((o) => o.kind === 'stair');
        check('the room below carries the flight up, standing on its floor', up?.dir === 'up' && up.to === S2 && up.wall === 'ceiling' && up.y0 === 0, JSON.stringify(up));
        const above = (v1.building?.neighbours || []).find((n) => n.zone === S2);
        check('and the room above comes with it, on its ceiling, its well cut', above?.spec.floor === 3 && above.spec.openings?.some((o) => o.kind === 'stair' && o.wall === 'floor' && o.dir === 'down' && o.y0 === -3), JSON.stringify(above?.spec));
        check('the floor above is somebody below\'s business, and back', _test.nextDoor(S1).includes(S2) && _test.nextDoor(S2).includes(S1));
        const L = roomLayout(v1.spec, []), at = (s) => [up.foot[0] + up.climb[0] * s, up.foot[1] + up.climb[1] * s];
        check('the flight climbs: its ground rises step by step to the floor above', L.groundAt(...at(0.1)) < 0.2 && Math.abs(L.groundAt(...at(up.len)) - 3) < 1e-6 && L.baseAt(...at(up.len / 2)) > 1, JSON.stringify([L.groundAt(...at(0.1)), L.groundAt(...at(up.len)), L.baseAt(...at(up.len / 2))]));
        // a body's width past the flight's edge is into the rail; further out is the floor beside it, free on the open side
        const off = up.w / 2 + 0.15;
        check('you can walk onto it from its foot but not step off its side', roomFree(L, ...at(0.3)) && !roomFree(L, at(2)[0] + off, at(2)[1]) && !roomFree(L, at(2)[0] - off, at(2)[1]), JSON.stringify(up));
        check('and past halfway up it you have gone up', openingCrossed(L, at(up.cross + 0.1))?.dir === 'up' && !openingCrossed(L, at(up.cross - 0.1)));
        world.zones.get(p.current_zone)?.players.delete(p.id);
        p.current_zone = S1; world.zones.get(S1).players.add(p.id);
        await run('room');
        sent.length = 0;
        await run('up');
        for (let i = 0; i < 80 && p.current_zone !== S2; i++) await new Promise((res) => setTimeout(res, 50));
        await new Promise((res) => setTimeout(res, 30));
        const next = sent.find((m) => m.type === 'room_view');
        check('going up the stairs moves you up, the Stage open on the floor above, come up by the flight', p.current_zone === S2 && next?.zone === S2 && next.via === S1 && !sent.some((m) => m.type === 'room_close'), JSON.stringify(sent.map((m) => [m.type, m.zone, m.via])));
        const Lh = roomLayout(next.spec, []), dn = next.spec.openings.find((o) => o.kind === 'stair'), arrive = openingInside(Lh, dn);
        check('typed, you arrive off its top step, facing on', roomFree(Lh, ...arrive.at) && !openingCrossed(Lh, arrive.at) && Lh.groundAt(...arrive.at) === 0, JSON.stringify(arrive));
      } finally {
        setBroadcast(was);
        for (const id of [S1, S2]) { world.zones.get(id)?.players.delete(p.id); _test.viewers.delete(id); world.zones.delete(id); }
        world.zones.delete(T); world.maps.delete(MAP); _test.clearBuildings();
        p.current_zone = saved; world.zones.get(saved)?.players.add(p.id);
      }
    }

    // a ship's ladder (docs/proposals/echelon-ladders.md): walked up at a climb's pace, crossed part way up, and stepped
    // off at the top in the room above, whose hatch behind the ladder you can't walk into
    {
      const F = flightOf(stairSpecOf({ at: [0, 3], climb: 'front', form: 'ladder', pitch: 80 }), 3), { head, ...rest } = F;
      const lo = roomLayout({ w: 4, d: 5, h: 3, openings: [{ kind: 'stair', wall: 'ceiling', dir: 'up', to: 'b', ...rest, y0: 0 }] });
      const hi = roomLayout({ w: 4, d: 5, h: 3, openings: [{ kind: 'stair', wall: 'floor', dir: 'down', to: 'a', ...rest, y0: -3 }] });
      const at = (s) => flightAt(F, s, 0), mid = at(F.len / 2), past = at(F.cross + 0.02);
      check('a ladder rises its deck in under half a metre of floor', F.n === 10 && F.len < 0.5 && F.well0 < -0.5, JSON.stringify(F));
      check('on it you climb at about 0.6 m a second, off it you walk', Math.abs(climbPace(lo, ...mid, 1.68) * 1.68 * F.rise / F.len - 0.6) < 0.01 && climbPace(lo, 0, 1, 1.68) === 1);
      check('part way up it you have gone up, and not before', openingCrossed(lo, past, lo.groundAt(...past))?.dir === 'up' && !openingCrossed(lo, at(0.05), lo.groundAt(...at(0.05))));
      check('above, you stand on its rungs where you came up and on the deck past its head', roomFree(hi, ...past, hi.groundAt(...past)) && roomFree(hi, ...at(F.len + 0.3), 0));
      check('and the open hatch behind it is no floor to walk on', !roomFree(hi, ...at(-0.45), 0));
    }

    // a tower's lift (Solenne Residences, from content): every floor is on the walk, the car is one room
    // whose doors open on the floor it's parked at, and riding it is the elevator's own `floor <n>`
    if (world.zones.get('zone_solenne_elevator')?.flags?.room) {
      const LOBBY = 'zone_solenne_lobby', CAR = 'zone_solenne_elevator', F8 = 'zone_solenne_residences', A8 = 'zone_solenne_apt_a';
      const sent = [], was = getBroadcast(), saved = p.current_zone;
      setBroadcast((z, msg, ex, to) => { if (to === p.id) sent.push(msg); return was?.(z, msg, ex, to); });
      const wait = async (ok, ms = 8000) => { for (let i = 0; i < ms / 50 && !ok(); i++) await new Promise((res) => setTimeout(res, 50)); };
      try {
        _test.clearBuildings();
        const bld = _test.buildingOfRoom(LOBBY);
        check('Solenne is one walk, lobby to sky pad, with no problems', bld && !bld.plan.problems.length && [CAR, F8, A8, 'zone_solenne_penthouse', 'zone_solenne_helipad'].every((z) => bld.b.walk.includes(z)), JSON.stringify(bld?.plan.problems));
        const stops = bld?.plan.lifts?.[CAR]?.stops || [];
        check('the lift stops are stacked bottom to top, each above the last', stops.length === (world.zones.get(CAR).flags.elevator_floors || []).length &&   // every floor the car lists above the lobby
           stops.every((s, i) => !i || s.y > stops[i - 1].y), JSON.stringify(stops.map((s) => [s.n, s.y])));
        world.zones.get(p.current_zone)?.players.delete(p.id);
        p.current_zone = LOBBY; world.zones.get(LOBBY).players.add(p.id); p._elevatorAt = null;
        await run('room');
        sent.length = 0;
        await run('in');
        await wait(() => sent.some((m) => m.type === 'room_view' && m.zone === CAR));
        const car = sent.find((m) => m.type === 'room_view' && m.zone === CAR);
        check('walking into the car keeps the Stage open, with its panel of real floors', car?.via === LOBBY && car.lift?.floors.map((f) => f.n).join() === [1, ...world.zones.get(CAR).flags.elevator_floors.map((f) => f.n)].join() && car.lift.at === 1, JSON.stringify(car?.lift));
        check('parked at the lobby, the car is open on the lobby', car?.spec.openings?.some((o) => o.kind === 'door' && o.to === LOBBY && o.dir === 'out') && car.building?.neighbours?.map((n) => n.zone).join() === LOBBY, JSON.stringify(car?.spec.openings));
        sent.length = 0;
        await run('floor 4');   // the residences, floor 8 before the plates refit
        await wait(() => sent.some((m) => m.type === 'room_view' && m.ride));
        const up = sent.find((m) => m.type === 'room_view' && m.ride);
        check('a ride opens the car\'s doors on that floor, the landing drawn level with it', up?.zone === CAR && up.lift?.at === 4 && up.spec.openings.some((o) => o.kind === 'door' && o.to === F8 && o.dir === 'out') && up.building?.neighbours?.[0]?.zone === F8 && up.building.neighbours[0].spec.floor === 0, JSON.stringify(up?.spec?.openings));
        sent.length = 0;
        await run('out');
        await wait(() => p.current_zone === F8 && sent.some((m) => m.type === 'room_view'));
        const hall = sent.find((m) => m.type === 'room_view' && m.zone === F8);
        check('stepping out walks onto the residences floor, still in the Stage', p.current_zone === F8 && hall?.via === CAR && hall.building?.neighbours?.some((n) => n.zone === A8) && hall.building.neighbours.some((n) => n.zone === CAR && n.spec.floor === 0), JSON.stringify(hall?.building?.neighbours?.map((n) => [n.zone, n.spec.floor])));

        // the street door (building-stage.md step 5): out onto the pavement in GLASS on foot, and back in
        const FACADE = 'zone_district_914_908', STREET = 'zone_district_914_909';
        world.zones.get(p.current_zone)?.players.delete(p.id);
        p.current_zone = LOBBY; world.zones.get(LOBBY).players.add(p.id); p._elevatorAt = null;
        await run('room');
        await wait(() => sent.some((m) => m.type === 'room_view' && m.zone === LOBBY));
        const lobby = [...sent].reverse().find((m) => m.type === 'room_view' && m.zone === LOBBY);
        check("the lobby's street door is a doorway onto its facade", lobby?.spec.openings?.some((o) => o.kind === 'front' && o.dir === 'south' && o.to === FACADE), JSON.stringify(lobby?.spec?.openings));
        // the view from a high window is 256 KB, so it goes only to a client that asks, for a room it has open
        {
          const views = () => sent.filter((m) => m.type === 'room_outlook').length;
          check('a room opens without the city round it', views() === 0);
          emit('room.outlook', { playerId: p.id, zone: A8 });
          check("asking about a room you don't have open gets nothing", views() === 0);
          emit('room.outlook', { playerId: p.id, zone: LOBBY });
          emit('room.outlook', { playerId: p.id, zone: LOBBY });
          check('asking for it gets it, once however fast you ask', views() === 1 && sent.at(-1).zone === LOBBY && sent.at(-1).map?.length > 1, String(views()));
        }
        // a building the walker already holds isn't worked out again; one that goes a floor at a time still is
        {
          const all = buildingRoomsNear(915, 908, 4), have = new Set(all.map((b) => b.tile.x + ',' + b.tile.y)), again = buildingRoomsNear(915, 908, 4, null, have);
          check('a step leaves out the buildings you already hold, but not the ones sent by the floor',
            all.length > again.length && again.length > 0 && again.every((b) => b.band !== undefined) && all.filter((b) => b.band !== undefined).length === again.length, `${all.length} then ${again.length}`);
        }
        sent.length = 0;
        await run('south');
        await wait(() => sent.some((m) => m.type === 'freelook_open'));
        const street = sent.find((m) => m.type === 'freelook_open');
        check('out of the street door the room holds for the street, not the text', sent.some((m) => m.type === 'room_close' && m.street), JSON.stringify(sent.map((m) => m.type)));
        check('the street opens on foot in front of the door, facing away from it', p.current_zone === STREET && street?.stand?.foot && street.gx === 915 && street.gy === 909 && street.stand.yaw === 180 && street.stand.y < 0, JSON.stringify([p.current_zone, street?.stand]));
        check('and the server has you on that doorstep, not where you last stood in the road', Math.abs(p._footPos?.x - 915 - street?.stand?.x) < 0.01 && Math.abs(p._footPos?.y - 909 - street?.stand?.y) < 0.01, JSON.stringify(p._footPos));
        check("the street comes with the building's door: its facade's tile, the edge it's on and its width", street?.doors?.some((d) => d.gx === 915 && d.gy === 908 && d.edge === 'south' && d.w > 1 && d.slide), JSON.stringify(street?.doors));
        sent.length = 0;
        await run('north');
        await wait(() => sent.some((m) => m.type === 'room_view' && m.zone === LOBBY));
        check('walking in tells the client a Stage is coming, so it keeps the street for the walk back out', sent.some((m) => m.type === 'freelook_close' && m.indoors), JSON.stringify(sent.filter((m) => m.type === 'freelook_close')));
        const back = sent.find((m) => m.type === 'room_view' && m.zone === LOBBY);
        check('walking back in closes the street and opens the lobby stood in its street door', back?.via === FACADE && sent.some((m) => m.type === 'freelook_close') && !p._onFoot, JSON.stringify(sent.map((m) => m.type)));
      } finally {
        setBroadcast(was);
        for (const id of [LOBBY, CAR, F8, 'zone_district_914_909']) { world.zones.get(id)?.players.delete(p.id); _test.viewers.delete(id); }
        p._onFoot = false;
        p._elevatorAt = null; p._elevator = null;
        p.current_zone = saved; world.zones.get(saved)?.players.add(p.id);
      }
    }

    // a room's outlook: the tile its building stands on, and the bearing from its way in
    {
      const TILE = '__roomstage_test_tile__';
      world.zones.set(TILE, { id: TILE, name: TILE, flags: {}, exits: {}, map_id: 'map_world', grid_x: 915, grid_y: 908, players: new Set(), npcs: new Set(), enemies: new Set(), corpses: new Set() });
      Object.assign(world.zones.get(APT), { parent_zone: TILE, marker: '30', exits: { west: PLAIN } });
      const o = _test.outlookOf(APT);
      check('a flat looks out from its building, its storey and away from its door', o?.gx === 915 && o.gy === 908 && o.storey === 30 && o.bearing === 90, JSON.stringify(o));
      const full = _test.outlookPayload(APT);
      check('room_outlook carries a map window', full?.type === 'room_outlook' && full.map?.length > 1);
      check('room_outlook carries the fields flights go between', Array.isArray(full?.fields) && full.fields.length > 0 && full.fields.every((f) => f.id && Number.isFinite(f.gx) && typeof f.pad === 'boolean'), JSON.stringify(full?.fields)?.slice(0, 160));
      check('room_outlook carries who is flying', Array.isArray(full?.contacts));


      Object.assign(world.zones.get(APT), { parent_zone: null, marker: null, exits: {} });
      world.zones.delete(TILE);
      check('a room with no tile has no outlook', _test.outlookOf(APT) === null);
    }

    // arrange: a placed piece to another wall, with the Stage open so the viewer is sent it
    const sent = [], prevBroadcast = getBroadcast();
    setBroadcast((z, msg, ex, to) => { if (to === p.id) sent.push(msg); return prevBroadcast?.(z, msg, ex, to); });
    try {
      const rowNamed = (re) => getZoneFurniture(APT).find((f) => f.origin === 'player' && re.test(f.name));
      const sofaRow = rowNamed(/sofa/i);
      const settle = () => new Promise((res) => setTimeout(res, 50));
      const overlapIn = async () => {
        const v = await _test.viewPayload(p, APT, spec);
        const fp = roomLayout(spec, v.pieces).placed.filter((x) => !(x.arche === 'screen' && !x.crt)).map((x) => { const q = Math.round(((x.turn % 360) + 360) % 360 / 90) % 2; const hw = (q ? x.d : x.w) / 2, hd = (q ? x.w : x.d) / 2; return [x.u - hw, x.u + hw, x.v - hd, x.v + hd]; });
        for (let i = 0; i < fp.length; i++) for (let j = i + 1; j < fp.length; j++) { const a = fp[i], b = fp[j]; if (a[0] < b[1] - 1e-6 && a[1] > b[0] + 1e-6 && a[2] < b[3] - 1e-6 && a[3] > b[2] + 1e-6) return JSON.stringify(v.pieces.map((x) => [x.name, x.spot])); }
        return '';
      };

      r = await run('arrange busted sofa left');
      await settle();
      check('arrange moves a placed piece against the named wall', /against the left wall/i.test(r?.message || '') && rowNamed(/sofa/i)?.flags?.spot?.wall === 'left', `${r?.message} ${JSON.stringify(rowNamed(/sofa/i)?.flags?.spot)}`);
      const moved = sent.filter((m) => m.type === 'room_piece' && m.piece?.id === sofaRow?.id).at(-1);
      check('a viewer gets room_piece with the new spot', moved?.piece?.spot?.wall === 'left', JSON.stringify(moved));
      let clash = await overlapIn();
      check('the moved piece stands in nothing', !clash, clash);
      r = await run('arrange busted sofa left');
      check('arrange to the wall a piece is on says so', /already against the left wall/i.test(r?.message || ''), r?.message);

      r = await run('arrange coldbox window');
      check('window is the front wall', rowNamed(/coldbox/i)?.flags?.spot?.wall === 'front', `${r?.message} ${JSON.stringify(rowNamed(/coldbox/i)?.flags?.spot)}`);
      r = await run('arrange busted sofa against the door wall');
      check('door is the back wall', rowNamed(/sofa/i)?.flags?.spot?.wall === 'back', `${r?.message} ${JSON.stringify(rowNamed(/sofa/i)?.flags?.spot)}`);
      check('arrange reads past filler words and "wall"', JSON.stringify(_test.parseArrange(['the', 'busted', 'sofa', 'by', 'the', 'window', 'wall'])) === JSON.stringify({ target: 'busted sofa', wall: 'front' }));

      // the sofa and the fridge take the back wall up to the doorway, so the stool has no room there
      r = await run('arrange coldbox door');
      check('the fridge fits beside the sofa on the back wall', rowNamed(/coldbox/i)?.flags?.spot?.wall === 'back', `${r?.message} ${JSON.stringify(rowNamed(/coldbox/i)?.flags?.spot)}`);
      const stoolBefore = JSON.stringify(rowNamed(/barstool/i)?.flags?.spot);
      r = await run('arrange barstool door');
      check('a full wall refuses', /no room for the .* against that wall/i.test(r?.message || '') && JSON.stringify(rowNamed(/barstool/i)?.flags?.spot) === stoolBefore, `${r?.message} ${JSON.stringify(rowNamed(/barstool/i)?.flags?.spot)}`);
      clash = await overlapIn();
      check('after the moves nothing stands in anything else', !clash, clash);

      // no wall: back to the spot place would pick now, facing the screen
      r = await run('arrange busted sofa');
      check('arrange with no wall puts the sofa back facing the screen', Array.isArray(rowNamed(/sofa/i)?.flags?.spot?.at) && /put the .* back/i.test(r?.message || ''), `${r?.message} ${JSON.stringify(rowNamed(/sofa/i)?.flags?.spot)}`);

      // refusals: somebody on it, somebody else's room, an authored piece, nothing by that name
      p.posture = 'sitting'; p.sittingOn = sofaRow?.name;
      r = await run('arrange busted sofa right');
      check('arrange refuses a piece someone is sitting on', /using the/i.test(r?.message || '') && Array.isArray(rowNamed(/sofa/i)?.flags?.spot?.at), r?.message);
      p.posture = savedPosture || 'standing'; p.sittingOn = null;

      setApartmentCache(APT, { zone_id: APT, owner_id: '__someone_else__', owner_type: 'player' });
      r = await run('arrange coldbox right');
      check('arrange refuses someone who does not control the room', /isn't your place/i.test(r?.message || '') && rowNamed(/coldbox/i)?.flags?.spot?.wall === 'back', r?.message);
      setApartmentCache(APT, { zone_id: APT, owner_id: p.id, owner_type: 'player' });

      await insertFurniture({ id: '__roomstage_fixed__', zone_id: APT, name: 'bolted shelf', description: 'A shelf bolted to the floor.', flags: JSON.stringify({ interactions: ['lean'] }), object_type: 'furniture' });
      r = await run('arrange bolted shelf left');
      check('arrange refuses an authored piece', /fixed in place/i.test(r?.message || ''), r?.message);
      await deleteFurniture('__roomstage_fixed__');

      r = await run('arrange grand piano left');
      check('arrange names a piece that is not there', /no "grand piano" in here/i.test(r?.message || ''), r?.message);

      // arrange layout: the arrange mode's Save (client/game/js/panels/room-arrange.js), every moved piece at once
      {
        const spec2 = _test.stageSpec(APT);
        const pcs = (await _test.roomPieces(APT, spec2)).filter((x) => !x.annex);
        const sofa = pcs.find((x) => /sofa/i.test(x.name)), box = pcs.find((x) => /coldbox/i.test(x.name));
        check('a player piece is sent as placed, so the owner may drag it', !!sofa?.placed && !!box?.placed);
        const rest = pcs.filter((x) => x !== sofa && x !== box);
        const sL = placeSpot(spec2, rest, sofa.arche, sofa.dims, { crt: sofa.crt, form: sofa.form, wall: 'left' });
        const bF = sL && placeSpot(spec2, [...rest, { ...sofa, spot: sL }], box.arche, box.dims, { crt: box.crt, form: box.form, wall: 'front' });
        check('the layout check has two free spots to try', !!sL && !!bF, JSON.stringify([sL, bF]));
        sent.length = 0;
        r = await run(`arrange layout ${sofa.id}@left:${sL?.along} ${box.id}@front:${bF?.along}`);
        await settle();
        check('arrange layout moves every piece in it', rowNamed(/sofa/i)?.flags?.spot?.wall === 'left' && rowNamed(/coldbox/i)?.flags?.spot?.wall === 'front', `${r?.message} ${JSON.stringify([rowNamed(/sofa/i)?.flags?.spot, rowNamed(/coldbox/i)?.flags?.spot])}`);
        check('arrange layout answers room_arranged ok', sent.some((m) => m.type === 'room_arranged' && m.ok === true), JSON.stringify(sent.filter((m) => m.type === 'room_arranged')));
        const sends = sent.filter((m) => m.type === 'room_piece');
        check('a viewer gets the whole room once, not a piece at a time', sends.length === 1 && Array.isArray(sends[0].pieces), JSON.stringify(sends.map((m) => Object.keys(m))));
        check('the flags round the spot are kept', !!rowNamed(/sofa/i)?.flags?.item_id, JSON.stringify(rowNamed(/sofa/i)?.flags));
        clash = await overlapIn();
        check('after a layout nothing stands in anything else', !clash, clash);

        r = await run(`arrange layout ${sofa.id}@left:${sL?.along}`);
        check('a second layout straight after is held, so a looping client costs no queries', /give it a moment/i.test(r?.message || ''), r?.message);

        // all or nothing: two pieces on one spot, and neither moves
        const before = JSON.stringify([rowNamed(/sofa/i)?.flags?.spot, rowNamed(/coldbox/i)?.flags?.spot]);
        sent.length = 0;
        r = await run(`arrange layout ${sofa.id}@0,5,0 ${box.id}@0,5,0`);
        const no = sent.find((m) => m.type === 'room_arranged');
        check('a layout with a clash is refused whole', /nothing moved/i.test(r?.message || '') && no?.ok === false && no.bad.length > 0 && JSON.stringify([rowNamed(/sofa/i)?.flags?.spot, rowNamed(/coldbox/i)?.flags?.spot]) === before, `${r?.message} ${JSON.stringify(no)}`);
        r = await run('arrange layout nonsense');
        check('a layout that does not parse moves nothing', /didn't make sense/i.test(r?.message || ''), r?.message);
        r = await run('arrange layout __nope__@left:1');
        check('a layout naming a piece that is not there moves nothing', /isn't there any more/i.test(r?.message || ''), r?.message);
        const flat = { arche: 'screen', crt: false, dims: dimsOf('screen') };
        check('a hung screen is never out in the room', pieceHangs(flat) && !spotFits(spec2, [], flat, { at: [0, 5], turn: 0 }));
        // the admin mode: staff on a local database set any room up (content files off, so a run writes nothing)
        r = await run(`arrange layout +item_nope@0,5,0`);
        check('a player cannot add a piece', /for staff/i.test(r?.message || ''), r?.message);
        const savedRole = p.role;
        p.role = 'dev';
        _test.setSyncFiles(false);
        try {
          const furn = [...getItemCache().values()].find((it) => it.type === 'furniture' && rowDrawn({ object_type: 'furniture', flags: { ...(it.flags || {}), item_id: it.id } }));
          if (!_test.adminHere(p)) check('the admin mode is offered only on a local database', !(await _test.viewPayload(p, APT, spec2)).admin);
          else if (furn) {
            const v = await _test.viewPayload(p, APT, spec2);
            check('staff on a local database are offered the admin mode', v.admin === true);
            sent.length = 0;
            await run('arrange catalog');
            const cat = sent.find((m) => m.type === 'room_catalog');
            check('arrange catalog sends every furniture item with its look', Array.isArray(cat?.items) && cat.items.some((it) => it.id === furn.id && it.arche && Array.isArray(it.dims)), JSON.stringify(cat?.items?.slice(0, 2)));
            await insertFurniture({ id: '__roomstage_fixed2__', zone_id: APT, name: 'bolted shelf', description: 'A shelf bolted to the floor.', flags: JSON.stringify({ interactions: ['lean'] }), object_type: 'furniture' });
            const fixed = getZoneFurniture(APT).find((f) => f.id === '__roomstage_fixed2__');
            check('a staff-test authored row is authored', fixed?.origin === 'authored', fixed?.origin);
            sent.length = 0;
            r = await run(`arrange layout +${furn.id}@0.5,5,90 __roomstage_fixed2__@left:2`);
            await settle();
            const made = getZoneFurniture(APT).find((f) => f.flags?.item_id === furn.id && f.origin === 'authored' && f.id !== '__roomstage_fixed2__');
            check('staff add a catalog piece as an authored row with its spot', !!made && JSON.stringify(made.flags.spot) === JSON.stringify({ at: [0.5, 5], turn: 90 }), `${r?.message} ${JSON.stringify(made?.flags?.spot)}`);
            check('staff move an authored piece', getZoneFurniture(APT).find((f) => f.id === '__roomstage_fixed2__')?.flags?.spot?.wall === 'left', r?.message);
            r = await run(`arrange layout -${made?.id} -__roomstage_fixed2__`);
            check('staff take pieces out', !getZoneFurniture(APT).some((f) => f.id === made?.id || f.id === '__roomstage_fixed2__'), r?.message);
          }
        } finally {
          p.role = savedRole;
          _test.setSyncFiles(true);
          await deleteFurnitureWhere("DELETE FROM furniture WHERE zone_id = $1 AND origin = 'authored'", [APT]).catch(() => {});
        }
        check('cleanSpot rounds to centimetres and quarter turns', JSON.stringify(cleanSpot({ at: [1.234, 2], turn: 100 })) === JSON.stringify({ at: [1.23, 2], turn: 90 }) && cleanSpot({ wall: 'roof', along: 1 }) === null);
      }
    } finally {
      setBroadcast(prevBroadcast);
    }

    r = await run('room close');
    check('room close shuts it', !_test.viewers.get(APT)?.has(p.id));

    // take a piece back: it leaves the room
    r = await run('take barstool');
    check('take still picks a piece up', /pick up the wobbly barstool/i.test(r?.message || ''), r?.message);
    check('resolveSpot reads a wall spot in metres', resolveSpot({ w: 4, d: 5, unit: 'm' }, { wall: 'left', along: 2 }, [1, 0.5, 1]).u === -2 + 0.27);
  } finally {
    p.current_zone = savedZone; p.posture = savedPosture; p.sittingOn = savedOn;
    delete p._carriedWeight;
    _test.viewers.delete(APT); _test.where.delete(p.id);
    await deleteFurnitureWhere('DELETE FROM furniture WHERE zone_id=$1', [APT]).catch(() => {});
    await query('DELETE FROM player_inventory WHERE player_id=$1 AND item_id = ANY($2)', [p.id, [TV, SOFA, FRIDGE, STOOL]]).catch(() => {});
    world.apartments.delete(APT);
    world.zones.delete(APT); world.zones.delete(PLAIN); world.zones.delete(BATH);
  }
  // THE EN-SUITE'S PRIVACY DOOR is a lock in the Stage, worked from whichever side you're on (Solenne 30-B)
  {
    const FLAT = 'zone_solenne_apt_b', EN = 'zone_solenne_apt_b_bath', spec = world.zones.get(FLAT) && _test.stageSpec(FLAT);
    if (spec?.annex) {
      // the bolt as the content file has it, open: a fresh database had it shot, and from inside a shot bolt you
      // slide it back before you go, so `pass` is false
      const was = p.current_zone, bolt = doorOnLink(EN, 'out', FLAT), shot = bolt?.lock_state;
      if (bolt) bolt.lock_state = 'unlocked';
      try {
        p.current_zone = FLAT;
        const out = (await _test.locksOf(p, FLAT, spec)).find((k) => k.annex);
        check('a flat\'s en-suite door is sent as a lock, worked `in` from the flat', out?.to === EN && out.dir === 'in' && out.lock === true && out.inside === false, JSON.stringify(out));
        p.current_zone = EN;
        const inn = (await _test.locksOf(p, FLAT, spec)).find((k) => k.annex);
        check('and `out` from inside the en-suite', inn?.to === FLAT && inn.dir === 'out' && inn.inside === true && inn.pass === true, JSON.stringify(inn));
        check('a flat with an en-suite carries its locks with no building plan needed', !!(await _test.viewPayload(p, FLAT, spec)).locks?.some((k) => k.annex));
      } finally { p.current_zone = was; if (bolt) bolt.lock_state = shot; }
    }
  }

  // ── ONE DOOR ON ONE SPOT ──
  // A building's street door is drawn by the street view, from both sides, so its lock goes to the room as `glass`: the
  // reader and the hologram, and no leaves. Eight buildings' weren't, and two pairs of leaves stood in one doorway
  // (2026-12-25).
  {
    const doors = _test.streetLocks(), twice = doors.filter((d) => d.locks.length > 1 || d.locks.some((k) => !k.glass)).map((d) => d.entry);
    check('street doors: every one is drawn once, by the street, and the room behind it draws no leaves of its own', doors.length > 40 && !twice.length, `${doors.length} doors; twice: ${twice.join(', ')}`);
  }

  // ── WHO YOU CAN SEE INTO FROM THE STREET (sight.js) ──
  // A room's people go to somebody outside only when they stand in front of one of its windows: just outside one, yes;
  // the same distance inside the wall's line (so behind it, in the building), or across the city, no.
  {
    const bundles = buildingRoomsNear(915, 905, 12);
    {
      // the doors of the rooms round yours (nearDoors), so a door you can see from here is drawn and not a bare hole
      const HALL = 'zone_solenne_hall_24', near = getZone(HALL) ? await _test.nearDoors(HALL) : null, all = Object.entries(near || {});
      check('near doors: the rooms round yours say how their doors stand, and yours isn\'t among them', !near || (all.length > 0 && !near[HALL] && all.every(([, l]) => l.length && l.every((k) => k.to && k.dir && typeof k.open === 'boolean' && k.yours === false))), JSON.stringify(all.slice(0, 2)));
      const own = near ? new Set(_test.stageSpec(HALL).openings.map((o) => o.to)) : new Set();
      check('near doors: a door of your own room isn\'t sent again from its other side', !all.some(([z, l]) => own.has(z) && l.some((k) => k.to === HALL)), JSON.stringify(all.filter(([z]) => own.has(z))));
      // (across every building near, since the first one found may have no door on a lock or a latch in it)
      const sentOut = bundles.filter((b) => b.rooms).map(withDoors), carrying = sentOut.flatMap((b) => b.rooms).filter((r) => r.doors);
      check('near doors: rooms sent to the street carry their doors, and the kept copy isn\'t written to', carrying.length > 0 && carrying.every((r) => r.doors.length && r.doors.every((k) => k.to && k.yours === false)) && !bundles.some((b) => (b.rooms || []).some((r) => r.doors)), `${carrying.length} rooms with doors in ${bundles.length} buildings`);
      const cars = bundles.flatMap((b) => b.rooms || []).filter((r) => r.stop);
      check('a lift car goes to the client with its panel, from outside it too', cars.every((r) => r.lift?.floors?.length), cars.filter((r) => !r.lift?.floors?.length).map((r) => r.key).slice(0, 4).join(', '));
    }
    let hit = null;
    for (const b of bundles) for (const rm of b.rooms || []) { const w = !hit && !b.vessel && !rm.stop && windowsOf(rm)[0]; if (w) hit = { b, rm, w }; }
    // the street window's rooms carry what isn't furniture too (index.js loosePieces): plants, the rug, the movable decor
    const full = bundles.flatMap((b) => b.rooms || []).filter((rm) => rm.spec?.decorPieces?.length);
    check('rooms near: a room goes with its movable decor, not only its furniture', full.length > 0 && full.every((rm) => rm.pieces.some((p) => isDecorId(p.id))),
      full.length ? full.filter((rm) => !rm.pieces.some((p) => isDecorId(p.id))).map((rm) => rm.zone).slice(0, 4).join(', ') : 'no room near has any');
    check('sight: some room near the middle of Coldwater has a street window', !!hit, String(bundles.length));
    if (hit) {
      const { b, rm, w } = hit, mx = b.tile.x + (w.a[0] + w.b[0]) / 2, my = b.tile.y + (w.a[1] + w.b[1]) / 2, k = m2t(3);
      check('sight: just outside a window you see in', roomsThroughWindows([b], mx - w.n[0] * k, my - w.n[1] * k).has(rm.zone), rm.zone);
      check('sight: from across the city you do not', !roomsThroughWindows([b], mx + 60, my + 60).has(rm.zone));
      const seen = roomsThroughWindows([b], mx + w.n[0] * k, my + w.n[1] * k);
      check('sight: inside, behind the window wall, it does not count', !seen.has(rm.zone) || windowsOf(rm).length > 1, rm.zone);   // (another of its windows may face that way)
    }
  }
}
