// approach regression suite: who comes up to you, the frame it opens, the answers.
import { _test, _reset, _setRand, PREFIX } from './index.js';
import { getRelation } from '../../server/engine/relations.js';
import { world } from '../../server/engine/world.js';

const ZONE = 'zone_regress_approach', HOME = 'zone_regress_approach_home';
const npc = (id, extra = {}) => ({ id, name: `${id.split('_').pop()} Regress`, zone_id: ZONE, current_zone: ZONE, flags: {}, ...extra });
const player = (rels = {}) => ({ id: 'regress_approach_p', handle: 'Tester', current_zone: ZONE, _relations: new Map(Object.entries(rels)) });

export default async function regress({ check }) {
  const sent = [];
  _test.setBroadcast((zone, msg, except) => sent.push({ zone, msg, except }));
  _setRand(() => 0);
  const friend = npc('npc_regress_approach_friend');
  const stranger = npc('npc_regress_approach_stranger');
  const FRIENDLY = { familiarity: 10, warmth: 40 };

  _reset();
  check('a stranger out in public leaves you alone', _test.whoApproaches(player(), ZONE, { npcs: [stranger], zone: { id: ZONE, flags: {} } }) === null);
  const p = player({ [friend.id]: FRIENDLY });
  const pick = _test.whoApproaches(p, ZONE, { npcs: [friend, stranger], zone: { id: ZONE, flags: {} } });
  check('somebody who knows you comes over', pick?.npc.id === friend.id && pick.kind === 'public' && pick.tier === 'familiar', JSON.stringify(pick && { id: pick.npc.id, kind: pick.kind, tier: pick.tier }));
  _reset();
  check('…but not in a shop', _test.whoApproaches(p, ZONE, { npcs: [friend, npc('npc_regress_approach_shop', { npc_type: 'vendor' })], zone: { id: ZONE, flags: {} } }) === null);
  check('…or by somebody on duty', _test.whoApproaches(p, ZONE, { npcs: [{ ...friend, flags: { personality: 'guard' } }], zone: { id: ZONE, flags: {} } }) === null);

  // Coming over opens the panel with the answers and the parley box.
  _reset();
  sent.length = 0;
  const live = { ...p, current_zone: ZONE };
  world.players.set(live.id, live);
  _test.approachNow(live, { npc: friend, kind: 'public', tier: 'familiar' }, (z, m) => { sent.push(m); });
  check('the room hears them come over', sent.some((m) => m.type === 'zone_event' || m.type === 'output'));
  check('the conversation is open', _test.open.get(live.id)?.npcId === friend.id);

  // A clicked answer gets a reply and the rest of the answers.
  const conv = _test.open.get(live.id);
  const next = await _test.choose(live, friend, conv, 'how');
  check('a clicked answer is answered, and the panel keeps going', next?.type === 'dialogue' && next.npcId === PREFIX + friend.id && next.options.some((o) => o.next === '__talk__') && !next.options.some((o) => o.next === 'how'), JSON.stringify(next));
  check('…with the box for your own words', next?.parley === true);
  const bye = await _test.choose(live, friend, conv, '__end__');
  check('see you around ends it', bye?.type === 'dialogue_end' && !_test.open.has(live.id));

  // Their home.
  _reset();
  const resident = npc('npc_regress_approach_res', { home_zone: HOME, zone_id: HOME, current_zone: HOME });
  const sp = player();
  const hp = _test.whoApproaches(sp, HOME, { npcs: [resident], zone: { id: HOME, flags: { is_dwelling: true } } });
  check('walking into somebody\'s home, they ask what you\'re doing', hp?.kind === 'home' && hp.tier === 'stranger');
  check('somebody at their own shop counter or duty desk doesn\'t: that\'s their post, not their home', _test.whoApproaches(sp, HOME, { npcs: [resident], zone: { id: HOME, flags: {} } }) === null);
  check('somebody a plugin is holding there doesn\'t: a cell isn\'t their front room', _test.whoApproaches(sp, HOME, { npcs: [{ ...resident, _heldBy: 'jail' }], zone: { id: HOME, flags: { is_dwelling: true } } }) === null);
  const home = { ...sp, current_zone: HOME };
  world.players.set(home.id, home);
  _test.approachNow(home, hp, () => {});
  const before = getRelation(home, resident.id)?.warmth || 0;
  const out = await _test.choose(home, resident, _test.open.get(home.id), 'rude');
  check('a stranger who is rude to them in their home is thrown out', out?.type === 'dialogue_end' && (getRelation(home, resident.id)?.warmth || 0) < before);
  check('…and is still angry, so no friendly hello from them for a while', _test.whoApproaches(player({ [resident.id]: FRIENDLY }), HOME, { npcs: [resident], zone: { id: HOME, flags: { is_dwelling: true } } }) === null);
  _reset();
  const host = npc('npc_regress_approach_host', { home_zone: HOME, zone_id: HOME, current_zone: HOME });
  const pal = player({ [host.id]: FRIENDLY });
  const hp2 = _test.whoApproaches(pal, HOME, { npcs: [host], zone: { id: HOME, flags: { is_dwelling: true } } });
  check('a friend in their home is a friend', hp2?.kind === 'home' && hp2.tier === 'familiar');
  const pal2 = { ...pal, current_zone: HOME };
  world.players.set(pal2.id, pal2);
  _test.approachNow(pal2, hp2, () => {});
  const ok = await _test.choose(pal2, host, _test.open.get(pal2.id), 'friend');
  check('…and is asked to sit down', ok?.type === 'dialogue' && ok.options.some((o) => o.next === '__talk__'), JSON.stringify(ok));

  world.players.delete(live.id);
  _reset();
  _setRand(null);
  _test.setBroadcast(null);
}
