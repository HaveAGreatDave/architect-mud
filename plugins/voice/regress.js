// Voice regression suite. Run by tests/regress.js, never loaded in production.
//
// Two synthetic players in the harness player's room, turned on through enable()
// with their ICE servers cached first, so nothing calls Cloudflare and nothing is
// written to player_flags (the fake ids have no players row).
import { setLivePlayer, removeLivePlayer, addPlayerToZone, removePlayerFromZone } from '../../server/engine/world.js';
import { emit } from '../../server/engine/events.js';
import { enable, disable, peersOf, roomGroup, relaySignal, refreshZone, findInRoom, ROOM_CAP, commands, _test } from './index.js';

export default async function regress({ check, getPlayer }) {
  const me = getPlayer();
  const room = me.current_zone;
  const mk = (id, handle, role = 'player') => {
    const p = { id, handle, role, current_zone: room, _flags: new Map() };
    setLivePlayer(id, p);
    addPlayerToZone(id, room);
    _test.iceCache.set(id, { servers: _test.STUN_ONLY, until: Infinity });
    return p;
  };
  const ann = mk('p_voice_ann_test', 'VoiceAnn');
  const ben = mk('p_voice_ben_test', 'VoiceBen');
  const extra = [];
  const run = (p, line) => commands.voice(line ? line.split(' ') : [], line, p);

  try {
    check('a player with voice off hears nobody', peersOf(ann.id, roomGroup(room)).length === 0);

    await enable(ann);
    await enable(ben);
    const annPeers = _test.active.get(ann.id).peers;
    const benPeers = _test.active.get(ben.id).peers;
    check('two players with voice on in one room are paired', annPeers.has(ben.id) && benPeers.has(ann.id),
      JSON.stringify([[...annPeers.keys()], [...benPeers.keys()]]));
    check('a peer carries name, session and level', annPeers.get(ben.id)?.name === 'VoiceBen' && annPeers.get(ben.id)?.level === 'clear'
      && annPeers.get(ben.id)?.sid === _test.active.get(ben.id).sid, JSON.stringify(annPeers.get(ben.id)));
    check('nobody is their own peer', !annPeers.has(ann.id));

    check('a paired signal is relayed', relaySignal(ann.id, ben.id, { sdp: { type: 'offer', sdp: 'v=0' } }) === null);
    check('a signal to someone unpaired is dropped', relaySignal(ann.id, me.id, { sdp: {} }) === 'not paired');
    check('an oversized signal is dropped', relaySignal(ann.id, ben.id, { blob: 'x'.repeat(20_000) }) === 'too big');
    check('a signal from a player with voice off is dropped', relaySignal(me.id, ann.id, { sdp: {} }) === 'off');
    let rated = null;
    for (let i = 0; i < 200 && !rated; i++) rated = relaySignal(ann.id, ben.id, { c: i });
    check('a flood of signals hits the rate limit', rated === 'rate', String(rated));
    _test.active.get(ann.id).bucket.tokens = 60;

    // Leaving the room unpairs on zone.entered, from both sides.
    const elsewhere = room + '_voice_nowhere';
    removePlayerFromZone(ben.id, room);
    ben.current_zone = elsewhere;
    emit('zone.entered', { actor: ben, zone: elsewhere, from: room });
    check('leaving the room unpairs both sides', !_test.active.get(ann.id).peers.has(ben.id) && !_test.active.get(ben.id).peers.has(ann.id));
    ben.current_zone = room;
    addPlayerToZone(ben.id, room);
    emit('zone.entered', { actor: ben, zone: room, from: elsewhere });
    check('coming back pairs them again', _test.active.get(ann.id).peers.has(ben.id));

    // A block unpairs both ways; the server never pairs them while it stands.
    _test.active.get(ann.id).blocks.set(ben.id, 'VoiceBen');
    refreshZone(room);
    check('a block unpairs both sides', !_test.active.get(ann.id).peers.has(ben.id) && !_test.active.get(ben.id).peers.has(ann.id));
    _test.active.get(ann.id).blocks.delete(ben.id);
    refreshZone(room);
    check('lifting the block pairs them again', _test.active.get(ben.id).peers.has(ann.id));

    // A guest listens: paired, but marked as not speaking.
    const gus = mk('p_voice_gus_test', 'VoiceGus', 'guest');
    await enable(gus);
    check('a guest is paired but marked listen-only', _test.active.get(ann.id).peers.get(gus.id)?.speak === false);
    disable(gus.id);
    check('turning voice off unpairs at once', !_test.active.get(ann.id).peers.has(gus.id));
    extra.push(gus);

    // The room cap: the first ROOM_CAP are in, the next waits.
    for (let i = 0; i < ROOM_CAP; i++) { const p = mk(`p_voice_cap${i}_test`, `VoiceCap${i}`); extra.push(p); await enable(p); }
    const g = roomGroup(room);
    check(`a room's voice group stops at ${ROOM_CAP}`, g.members.length === ROOM_CAP && g.waiting.length >= 1, `${g.members.length}/${g.waiting.length}`);
    check('the first arrivals keep their place', g.members.some(p => p.id === ann.id) && g.members.some(p => p.id === ben.id));
    check('nobody hears more than 8', Math.max(...g.members.map(p => _test.active.get(p.id).peers.size)) === ROOM_CAP - 1);
    for (const p of extra) disable(p.id);

    check('findInRoom takes the start of a name', findInRoom(ann, 'voiceb')?.id === ben.id);
    const who = await run(ann, 'who');
    check('voice who names the peers', /VoiceBen/.test(who.message), who.message);
    const mute = await run(ann, 'mute VoiceBen');
    check('voice mute names who was muted', /VoiceBen/.test(mute.message), JSON.stringify(mute));
    const bare = await run(me, '');
    check('bare voice prints the state and help', /Voice is (on|off)/.test(bare.message) && /voice on/.test(bare.message));
    const none = await run(ann, 'block Nobodyhere');
    check('blocking a name not in the room is refused', none.type === 'error', JSON.stringify(none));

    emit('player.logout', { id: ann.id });
    check('logging out turns voice off and unpairs', !_test.active.has(ann.id) && !_test.active.get(ben.id).peers.has(ann.id));
  } finally {
    for (const p of [ann, ben, ...extra]) {
      disable(p.id, { tell: false });
      removePlayerFromZone(p.id, room);
      removeLivePlayer(p.id);
      _test.iceCache.delete(p.id);
    }
  }
}
