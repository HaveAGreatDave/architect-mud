// freetime regression suite: the plan is pure and covers the day, an out block names a real place and
// holds them there, a home block sends them in, and a home of several rooms is used and all counts as home.
import { world, getZone } from '../../server/engine/world.js';
import { isHomeOf, homeRoomsOf, _test as homeTest } from '../../server/engine/home-rooms.js';
import { gatherHookSync } from '../../server/engine/plugins.js';
import { normalizeGraph } from '../../server/engine/ai-behaviour.js';
import { on } from '../../server/engine/events.js';
import { getGameClock, getGameDate } from '../../server/engine/environment.js';
import { _test, plansFor } from './index.js';
import { openAt, pickBy } from './places.js';

export default async function regress({ check }) {
  const { dayPlan, planAt, routineAt, dayNumber, stops, homeward, outing, lingering, homeroom } = _test;

  // ── the plan ──
  let bad = null, out = 0, shortHome = 0;
  for (let i = 0; i < 400; i++) {
    const p = dayPlan(`n${i}`, 38000 + (i % 7));
    if (p[0].from !== 300 || p[p.length - 1].to !== 1740) bad ||= `n${i} runs ${p[0].from} to ${p[p.length - 1].to}`;
    p.forEach((b, k) => {
      if (k && b.from !== p[k - 1].to) bad ||= `n${i} has a gap at ${b.from}`;
      if (b.what === 'out') { out += b.to - b.from; if (b.stops[0].from !== b.from || b.stops[b.stops.length - 1].to !== b.to) bad ||= `n${i} stops don't fill ${b.from}`; }
      else if (k && k < p.length - 1 && b.to - b.from < 180) shortHome++;
    });
  }
  check('plan: every day is covered from dawn to dawn with no gap', !bad, bad || '');
  check('plan: staying in is for hours at a time', shortHome === 0, `${shortHome} short blocks`);
  const share = out / (400 * 1440);
  check('plan: people are out between a fifth and a half of the day', share > 0.2 && share < 0.5, share.toFixed(2));
  check('plan: the same person and day is the same plan', JSON.stringify(dayPlan('a', 9)) === JSON.stringify(dayPlan('a', 9)) && JSON.stringify(dayPlan('a', 9)) !== JSON.stringify(dayPlan('a', 10)));
  check('plan: half past one belongs to the night before', planAt({ id: 'a' }, '2076-08-13', 90).key.startsWith(`${dayNumber('2076-08-12')}:`));
  const W = [{ from: 9, to: 12, zone: 'z' }, { from: 23, to: 1, zone: 'y' }];
  check('routine: an authored window holds inside its hours, over midnight too', routineAt(W, 600)?.zone === 'z' && routineAt(W, 30)?.zone === 'y' && !routineAt(W, 780) && !routineAt(W, 60));
  check('routine: it opens early by the lead, and not before', routineAt(W, 530, 15)?.zone === 'z' && !routineAt(W, 520, 15));
  check('routine: it beats the plan', planAt({ id: 'a', flags: { home_routine: W } }, '2076-08-13', 600).room === 'z');

  // ── the places ──
  const anchorOf = (z) => z;
  const all = _test.placesFor(null, anchorOf), kinds = new Set(all.map((p) => p.kind));
  check('places: there are bars, food, parks and somewhere to watch a game', ['bar', 'food', 'park', 'game'].every((k) => kinds.has(k)), [...kinds].join());
  const priv = all.filter((p) => { const f = getZone(p.zone)?.flags || {}; return f.is_apartment || f.is_dwelling || f.private_to || f.residents_only; });
  check("places: nobody's home is on the list", !priv.length, priv.map((p) => p.zone).join());
  check("places: a bar isn't open at noon, and is at one in the morning", !openAt({ kind: 'bar' }, 12) && openAt({ kind: 'bar' }, 1) && openAt({ kind: 'park' }, 12));
  check("places: one cinema isn't swamped by sixty parks", pickBy([{ kind: 'cinema' }, ...Array.from({ length: 60 }, () => ({ kind: 'park' }))], 0.2, () => 1).kind === 'cinema');

  // ── the hooks, for somebody made up, with the plan's answer forced by an authored window ──
  const { minutes = 0 } = getGameClock(), h = minutes / 60;
  const root = 'regress_ft_flat', up = 'regress_ft_up', hall = 'regress_ft_hall';
  const mk = (id, flags) => world.zones.set(id, { id, name: id, map_id: 'regress_ft', flags, npcs: new Set(), players: new Set(), exits: {} });
  mk(root, { is_dwelling: true }); mk(up, { is_dwelling: true, private_to: root }); mk(hall, { private_to: root });
  homeTest.reset();
  const npc = { id: 'regress_ft_npc', name: 'Free Timer', npc_type: 'npc', zone_id: root, home_zone: root, flags: {}, posture: 'standing' };
  world.npcs.set(npc.id, npc);
  let heard = null; const off = on('npc.visit', (e) => { if (e.npc.id === npc.id) heard = e; });
  try {
    check('home: every living room of it counts, and the hall outside them does not', isHomeOf(npc, root) && isHomeOf(npc, up) && !isHomeOf(npc, hall) && homeRoomsOf(npc).join() === `${root},${up}`, homeRoomsOf(npc).join());
    check("home: somebody else's flat isn't", !isHomeOf({ home_zone: up }, root) && !isHomeOf({}, root));
    npc.flags.home_routine = [{ from: h - 1 < 0 ? h + 23 : h - 1, to: (h + 1) % 24, zone: up }];
    check('in: a home block sends them home', homeward({ npc, zoneId: 'nowhere' })?.why === 'staying in' && outing({ npc, zoneId: 'nowhere', anchorOf }) === null);
    check('in: the routine names the room', homeroom({ npc })?.zone === up);
    // find somebody the plan has out now, to stand in for
    npc.flags.home_routine = undefined;
    const base = npc.id;
    for (let i = 0; i < 4000 && planAt(npc, getGameDate(), minutes).what !== 'out'; i++) { npc.id = `${base}${i}`; }
    if (planAt(npc, getGameDate(), minutes).what === 'out') {
      const zone = all.find((p) => p.kind === 'bar').zone, p = _test.now(npc);
      check('out: nobody is sent home in the middle of it, and they have no room at home', homeward({ npc, zoneId: 'x' }) === null && homeroom({ npc })?.zone === null);
      stops.set(npc.id, { key: p.key, block: p.block, zone, kind: 'bar', n: 0, there: false, from: null, asked: 0, shut: new Set() });
      check('out: they keep going to the place they chose', outing({ npc, zoneId: 'x', anchorOf })?.zone === zone);
      check("out: they stay once they're there, and not before", !lingering({ npc, zoneId: 'x' }) && lingering({ npc, zoneId: zone })?.why === 'out');
      check('out: arriving is announced once, with when it ends', heard?.zone === zone && heard.until > Date.now());
      heard = null; lingering({ npc, zoneId: zone });
      check('out: and only once', heard === null);
      const s = stops.get(npc.id); s.there = false; s.from = null; s.asked = 0;
      for (let i = 0; i < 4; i++) outing({ npc, zoneId: 'the_step', anchorOf });
      check("out: a door they can't get through is given up on", s.shut.has(zone) && s.zone !== zone, String(s.zone));
    } else check('out: somebody is out at this hour, or it is the small hours', minutes >= 180 && minutes < 420, `${minutes}`);
    check('nobody plans for a robot, a cat, a consort or the dead', !plansFor({ ...npc, flags: { personality: 'robot' } }) && !plansFor({ ...npc, flags: { consort: true } }) && !plansFor({ ...npc, flags: { animal: true } }) && !plansFor({ ...npc, _dead: true }) && plansFor(npc));
  } finally {
    if (typeof off === 'function') off();
    for (const id of [...stops.keys()]) if (id.startsWith('regress_ft')) stops.delete(id);
    for (const id of [...world.npcs.keys()]) if (id.startsWith('regress_ft')) world.npcs.delete(id);
    for (const z of [root, up, hall]) world.zones.delete(z);
    homeTest.reset();
  }

  // ── content: a roll with nowhere to go leaves somebody standing where their shift ended, for good
  const dead = [];
  for (const n of world.npcs.values()) {
    const g = normalizeGraph(n.behaviour_graph);
    for (const [id, node] of Object.entries(g?.nodes || {})) {
      if (node.type !== 'random') continue;
      const lost = (node.data?.branches || []).length === 0 || node.data.branches.some((b, i) => !g.nodes[g.edges.find((e) => e.fromNode === id && e.fromPort === `branch_${i}`)?.toNode]);
      if (lost) dead.push(`${n.id}.${id}`);
    }
  }
  check('content: every random step in an NPC graph leads somewhere', !dead.length, `${dead.length}: ${dead.slice(0, 5).join()}`);
  const stub = [];
  for (const n of world.npcs.values()) {
    const g = normalizeGraph(n.behaviour_graph);
    for (const [id, node] of Object.entries(g?.nodes || {})) if (node.type === 'condition' && !g.edges.some((e) => e.fromNode === id)) stub.push(`${n.id}.${id}`);
  }
  check('content: every condition in an NPC graph leads somewhere', !stub.length, `${stub.length}: ${stub.slice(0, 5).join()}`);
  check('a condition written yes/no takes both ways', normalizeGraph({ _start: 'c', nodes: { c: { type: 'condition', yes: 'a', no: 'b' }, a: { type: 'wait' }, b: { type: 'wait' } } }).edges.map((e) => `${e.fromPort}>${e.toNode}`).join() === 'ifTrue>a,ifFalse>b');
  check("a random step written as options rolls between them", normalizeGraph({ _start: 'r', nodes: { r: { type: 'random', options: ['a', 'b'] }, a: { type: 'wait' }, b: { type: 'wait' } } }).edges.map((e) => `${e.fromPort}>${e.toNode}`).join() === 'branch_0>a,branch_1>b');

  // ── content: a home routine names rooms of that person's home ──
  const wrong = [];
  for (const n of world.npcs.values()) for (const w of n.flags?.home_routine || []) if (!homeRoomsOf(n).includes(w.zone)) wrong.push(`${n.id}: ${w.zone}`);
  check('content: every home_routine room is one of theirs', !wrong.length, wrong.join());
  check('content: a home routine hook answer reaches the engine', Array.isArray(gatherHookSync('npc.homeroom', { npc: { id: 'nobody', flags: {} } })));
}
