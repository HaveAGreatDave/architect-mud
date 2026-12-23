// Voice regression suite. Run by tests/regress.js, never loaded in production.
//
// Two synthetic players in the harness player's room, turned on through enable()
// with their ICE servers cached first, so nothing calls Cloudflare and nothing is
// written to player_flags (the fake ids have no players row).
import { setLivePlayer, removeLivePlayer, addPlayerToZone, removePlayerFromZone, registerTransientZone, removeTransientZone, setDoorCache, deleteDoorCache } from '../../server/engine/world.js';
import { emit } from '../../server/engine/events.js';
import { registerShutProvider } from '../../server/engine/movement-gates.js';
import { enable, disable, peersOf, roomGroup, relaySignal, refreshZone, refreshAround, throughOf, findInRoom, ROOM_CAP, commands, _test } from './index.js';

// A test-only shut (the shut seam is keyed by owner, so this replaces itself on a re-run and
// answers for one fake room only while a check holds it shut).
let shutForTest = null;
registerShutProvider((player, zone) => (shutForTest && zone?.id === shutForTest ? { shut: true, label: 'closed' } : null), 'voice:regress');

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
    check('a player with voice off hears nobody', peersOf(ann.id).length === 0);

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

    await throughChecks({ check, mk, extra, ben });
  } finally {
    for (const p of [ann, ben, ...extra]) {
      disable(p.id, { tell: false });
      removePlayerFromZone(p.id, room);
      removeLivePlayer(p.id);
      _test.iceCache.delete(p.id);
    }
    shutForTest = null;
  }
}

// THROUGH, the room next door (phase 2). Four fake rooms: a parlour and a study, two rooms of one
// building joined by a door that locks; a street tile off the parlour; and a second street tile
// off the first, which is phase 3's business and must stay unheard.
async function throughChecks({ check, mk, extra, ben }) {
  const id = n => `zone_voice_${n}_test`;
  const P = id('parlour'), S = id('study'), ST = id('street'), ST2 = id('street2');
  registerTransientZone({ id: P, name: 'Parlour', map_id: 'map_voice_test', flags: { is_interior: true }, exits: { east: S, south: ST } });
  registerTransientZone({ id: S, name: 'Study', map_id: 'map_voice_test', flags: { is_interior: true }, exits: { west: P } });
  registerTransientZone({ id: ST, name: 'Street', map_id: 'map_voice_world_test', flags: {}, exits: { north: P, east: ST2 } });
  registerTransientZone({ id: ST2, name: 'Street', map_id: 'map_voice_world_test', flags: {}, exits: { west: ST } });
  const door = { id: 'door_voice_test', zone_id: P, exit_dir: 'east', target_zone: S, hp: 50, is_open: 1, lock_state: 'unlocked', tags: { 'lock:keyed': {} } };
  setDoorCache(door.id, door);
  const put = (p, z) => { removePlayerFromZone(p.id, p.current_zone); p.current_zone = z; addPlayerToZone(p.id, z); };
  const dan = mk('p_voice_dan_test', 'VoiceDan'), eve = mk('p_voice_eve_test', 'VoiceEve'), fay = mk('p_voice_fay_test', 'VoiceFay');
  extra.push(dan, eve, fay);
  const peer = (a, b) => _test.active.get(a.id)?.peers.get(b.id) || null;
  try {
    put(dan, P); put(eve, S); put(fay, ST2);
    await enable(dan); await enable(eve); await enable(fay);
    check('rooms joined by an open door pair as through', peer(dan, eve)?.level === 'through' && peer(eve, dan)?.level === 'through',
      JSON.stringify([peer(dan, eve), peer(eve, dan)]));
    check('a through peer carries the exit it is heard by, from each side', peer(dan, eve)?.dir === 'east' && peer(eve, dan)?.dir === 'west');
    check('throughOf agrees both ways', throughOf(P).get(S) === 'east' && throughOf(S).get(P) === 'west');

    door.lock_state = 'locked';
    emit('door.sfx', { door, cue: 'lock' });
    _test.flushDoors();
    check('locking the door unpairs both sides', !peer(dan, eve) && !peer(eve, dan), JSON.stringify([peer(dan, eve), peer(eve, dan)]));
    check('a signal across a locked door is dropped', relaySignal(dan.id, eve.id, { sdp: {} }) === 'not paired');
    door.lock_state = 'unlocked';
    emit('door.sfx', { door, cue: 'unlock' });
    _test.flushDoors();
    check('unlocking the door pairs them again', peer(dan, eve)?.level === 'through' && peer(eve, dan)?.level === 'through');

    // A lock with no event (shop hours, an apartment's auto-lock): the next sweep or move finds it.
    door.lock_state = 'locked';
    refreshAround(P);
    check('a lock nobody announced is found on the next recompute', !peer(dan, eve));
    door.lock_state = 'unlocked';
    refreshAround(P);

    // In from the street: through a building's own front onto its parlour, shut by shop hours.
    put(fay, ST);
    emit('zone.entered', { actor: fay, zone: ST, from: ST2 });
    check('the street outside an open front pairs through', peer(fay, dan)?.level === 'through' && peer(dan, fay)?.dir === 'south');
    check('the study is two rooms away and not heard from the street', !peer(fay, eve));
    shutForTest = P;
    refreshAround(ST);
    check('a room shut for the night is shut to the street', !peer(fay, dan) && !peer(dan, fay));
    shutForTest = null;
    refreshAround(ST);

    // Street to street is phase 3 (the nine tiles), never through.
    put(dan, ST2);
    emit('zone.entered', { actor: dan, zone: ST2, from: P });
    check('two street tiles are not paired through', !peer(dan, fay) && !peer(fay, dan));

    // Clear wins over through for the same person, and a block reaches next door too.
    put(dan, P);
    emit('zone.entered', { actor: dan, zone: P, from: ST2 });
    _test.active.get(dan.id).blocks.set(eve.id, 'VoiceEve');
    refreshAround(P);
    check('a block holds through a door', !peer(dan, eve) && !peer(eve, dan));
    _test.active.get(dan.id).blocks.delete(eve.id);
    put(eve, P);
    emit('zone.entered', { actor: eve, zone: P, from: S });
    check('the same room is clear, not through', peer(dan, eve)?.level === 'clear' && !peer(dan, eve)?.dir);
    check('ben, elsewhere, hears none of it', !peer(ben, dan) && !peer(ben, eve));
  } finally {
    deleteDoorCache(door.id);
    for (const z of [P, S, ST, ST2]) {
      for (const p of [dan, eve, fay]) if (p.current_zone === z) removePlayerFromZone(p.id, z);
      removeTransientZone(z);
    }
  }
}
