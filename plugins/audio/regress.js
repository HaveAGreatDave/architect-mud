// Audio plugin regress.
//
// One case, and it is the one that shipped a bug: WHAT COUNTS AS A POWER DEVICE.
// The industrial ambient bed — the power-station roar and the utility-room hum —
// is chosen by looking for the room's power device, and that test used to be
// "has an HP bar", i.e. destructible. A microwave is destructible. So every
// Solenne apartment, the four Merrow units, the grocery and the laundromat ran a
// machine-room drone off a kitchen appliance, a folding table and a row of
// dryers, permanently, with nothing in the room to explain the noise.
export default async ({ check }) => {
  const { isPowerDevice } = await import('./index.js');

  // ── Combat audio ──────────────────────────────────────────────────────────
  // Same argument as the terrain checklist further down: the tables are the
  // system, and what goes wrong is not a wrong number, it is the world growing a
  // new weapon or damage type and this never finding out. An unmapped weapon is
  // a whole class of weapon that makes no sound, which nobody reports as a bug
  // because silence is not an error.
  {
    const { _combat } = await import('./index.js');
    await import('../../client/shared/tagCatalog.js');
    await import('../../client/shared/procedural-sfx.js');
    const P = globalThis.ProceduralSFX;
    const cat = globalThis.TAG_CATALOG;

    const skills = cat.weapon_skill.options;
    const unmapped = skills.filter(s => !_combat.COMBAT_WEAPON[s]);
    check('every weapon_skill has a combat sound', unmapped.length === 0, unmapped.join(', '));

    // damage_type is checked with `in`, not truthiness: `radiation` maps to null
    // ON PURPOSE (it makes no noise), and that is a decision somebody recorded
    // rather than a row they forgot. A NEW type would be neither and must fail.
    const types = cat.damage_type.options;
    const missing = types.filter(t => !(t in _combat.COMBAT_TYPE));
    check('every damage_type is accounted for, silence included', missing.length === 0, missing.join(', '));

    // Every action either table names has to be one the generator answers to —
    // a typo here is a cue that builds nothing, silently, forever.
    const cues = [...Object.values(_combat.COMBAT_WEAPON), ...Object.values(_combat.COMBAT_TYPE)].filter(Boolean);
    const dead = cues.filter(c => !P.buildCookingCue({ ...c, intensity: 0.6, seed: 1 })?.config?.layers?.length);
    check('every combat cue builds real layers', dead.length === 0, dead.map(c => c.action).join(', '));
    check('a miss builds a whiff', P.buildCookingCue({ action: 'whiff', weight: 0.4, intensity: 0.5, seed: 2 })?.config?.layers?.length > 0);

    // ⚠ A COMBAT CUE IS NOT A KITCHEN CUE. `sizzle` left at its own default is a
    // pan of frying food — 1.5s and two dozen randomised burst layers — and a
    // fight lands a hit every couple of seconds. Anything routed through a
    // continuous generator has to say how long it lasts, and the cap is the
    // check: this is about cost and about a hit sounding like a hit, not taste.
    const long = cues.filter(c => (P.buildCookingCue({ ...c, intensity: 0.6, seed: 3 })?.config?.duration ?? 0) > 0.75);
    check('no combat cue runs longer than a hit', long.length === 0,
      long.map(c => `${c.action}/${c.material || c.surface}`).join(', '));
    const fat = cues.filter(c => (P.buildCookingCue({ ...c, intensity: 0.6, seed: 3 })?.config?.layers?.length ?? 0) > 12);
    check('no combat cue is a particle field', fat.length === 0,
      fat.map(c => `${c.action} (${P.buildCookingCue({ ...c, intensity: 0.6, seed: 3 }).config.layers.length} layers)`).join(', '));

    // A blade to the head finds bone. The only place the body is modelled finer
    // than "meat".
    check('an edge to the head hits bone',
      _combat.combatCue(_combat.COMBAT_WEAPON.blades, { part: 'head', damage: 10 }).material === 'bone');
    check('…and anywhere else is still meat',
      _combat.combatCue(_combat.COMBAT_WEAPON.blades, { part: 'torso', damage: 10 }).material === 'wet_meat');
    // A club to the head is still a club — the bone rule is for edges only.
    check('a blunt weapon to the head does not become a chop',
      _combat.combatCue(_combat.COMBAT_WEAPON.clubs, { part: 'head', damage: 10 }).action === 'impact');

    // Intensity has to be audible at the bottom and saturate at the top, or a
    // real fight is either inaudible or uniformly maximal.
    const i = (d, c) => _combat.combatIntensity(d, c);
    check('a glancing blow is still audible', i(1) > 0.25, String(i(1)));
    check('a heavy blow is louder than a light one', i(30) > i(3));
    check('intensity is clamped at both ends', i(0) >= 0 && i(9999, true) <= 1);
    check('a crit is louder than the same damage without one', i(10, true) > i(10, false));

    // The exclusion that stops this doubling up with every other system that
    // routes through applyStrikeToPlayer — each of those owns its own sound.
    check('a shared strike is not voiced as combat', !_combat.COMBAT_SOURCES.has('strike'));
    check('…but a creature, an NPC and another player are',
      ['enemy', 'npc', 'pvp'].every(s => _combat.COMBAT_SOURCES.has(s)));

    // The recorded bodies under the synth (client/shared/combat-sfx.js). A class the tables name that the client
    // doesn't know is a blow that silently keeps only its synth.
    const C = await import('../../client/shared/combat-sfx.js');
    const named = [...new Set(cues.flatMap(c => c.body || []))];
    const unknown = named.filter(b => !C.combatBodyLayer(b, 1, 0.5));
    check('every body class a combat table names plays a recording', named.length > 0 && unknown.length === 0, unknown.join(', '));
    const blow = (p) => C.withCombatBody(P.buildCookingCue(p), p);
    const headCut = _combat.combatCue(_combat.COMBAT_WEAPON.blades, { part: 'head', damage: 10 });
    check('an edge to the head adds a bone snap to the meat', headCut.body.join() === 'blade,bone', headCut.body.join());
    check('a blunt crit adds a bone snap', _combat.combatCue(_combat.COMBAT_WEAPON.clubs, { damage: 10, critical: true }).body.includes('bone'));
    check('…and an ordinary punch is just the punch', _combat.combatCue(_combat.COMBAT_WEAPON.fists, { damage: 5 }).body.join() === 'punch');
    check('the table row is not changed by a head hit', _combat.COMBAT_WEAPON.blades.body.join() === 'blade');
    const punch = blow({ action: 'impact', surface: 'none', weight: 0.22, intensity: 0.6, seed: 9, body: ['punch'] });
    const synthOnly = P.buildCookingCue({ action: 'impact', surface: 'none', weight: 0.22, intensity: 0.6, seed: 9 });
    const taken = punch.config.layers.filter(l => l.sample);
    check('a blow keeps its synth and gains one take', taken.length === 1 && punch.config.layers.length === synthOnly.config.layers.length + 1);
    check('…which plays to its end', punch.config.duration >= taken[0].length / taken[0].rate - 1e-9);
    check('the same seed picks the same take', JSON.stringify(blow({ action: 'chop', material: 'wet_meat', intensity: 0.5, seed: 41, body: ['blade', 'bone'] }).config.layers)
      === JSON.stringify(blow({ action: 'chop', material: 'wet_meat', intensity: 0.5, seed: 41, body: ['blade', 'bone'] }).config.layers));
    const loud = [];
    for (const b of Object.keys(C.COMBAT_BODY)) for (let s = 0; s < 40; s++) { const l = C.combatBodyLayer(b, s, 1); if (!(l.gain <= 0.85)) loud.push(`${b}/${s}`); }
    check('no take is pushed past full scale', loud.length === 0, loud.slice(0, 5).join(', '));
    const fall = C.fallCue(5, 0.7).config.layers;
    check('a fall is a recording over a synth stand-in', fall.some(l => l.sample) && fall.some(l => l.alt));

    // The voices. Every voice plays every mood (a mood it lacks falls back), and every enemy type says which voice
    // it has: a new type without one is silent by accident, so it fails here.
    const deadVoice = [];
    for (const k of Object.keys(C.VOICES)) for (const m of C.VOICE_MOODS) if (!C.voiceLayer(k, m, 3, 0.5)) deadVoice.push(`${k}:${m}`);
    check('every voice has every mood', deadVoice.length === 0, deadVoice.join(', '));
    check('the Wilhelm scream is in the table', C.deathCryCue('man', 1, 'wilhelm')?.config.layers[0].sample === 'smp_field_voice_wilhelm');
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = new URL('../../content/enemies/', import.meta.url);
    const noVoice = readdirSync(dir).filter(f => f.endsWith('.json')).map(f => JSON.parse(readFileSync(new URL(f, dir), 'utf8')))
      .filter(e => !(['person', 'none'].includes(e.flags?.voice) || C.VOICES[e.flags?.voice])).map(e => e.id);
    check('every enemy type names its voice', noVoice.length === 0, noVoice.slice(0, 6).join(', '));
    check('a drone has no voice', _combat.voiceOfEnemy({ flags: { voice: 'none' } }) === null);
    const people = new Set(Array.from({ length: 12 }, (_, n) => _combat.voiceOfEnemy({ instanceId: `scav-${n}`, flags: { voice: 'person' } })));
    check('a person is a man or a woman, by the enemy', people.has('man') && people.has('woman') && people.size === 2, [...people].join());
    check('a player cries out in their own voice', _combat.voiceOfPlayer({ biological_sex: 'female' }) === 'woman' && _combat.voiceOfPlayer({}) === 'man');
    const foe = {};
    check('a crit always gets a cry', _combat.painVoice(foe, 'mutant', 0.5, true) === 'mutant:pain');
    check('…but not twice in a few seconds from one body', _combat.painVoice(foe, 'mutant', 1, true) === null);
    check('a light blow grunts, a heavy one hurts',
      (() => { for (let n = 0; n < 200; n++) { const v = _combat.painVoice({}, 'man', 0.4, false); if (v) return v === 'man:grunt'; } return false; })());
    const cry = C.combatVoiceCue({ voice: 'beast:pain', seed: 8, intensity: 0.7 });
    check('a voice on a blow is a cue of its own', cry?.config.layers.length === 1 && cry.config.layers[0].sample && cry.config.layers[0].gain <= 1);
    check('an unknown voice is silence, not an error', C.combatVoiceCue({ voice: 'robot:pain' }) === null && C.deathCryCue('none') === null);
  }

  check('a generator is a power device', isPowerDevice({ object_type: 'generator', hp_max: 100 }));
  check('…and so is a junction box', isPowerDevice({ object_type: 'junction_box', hp_max: 40 }));

  // The bug, pinned. Every one of these is a real row in the world that used to
  // qualify — same shape, same hp_max, no business humming.
  check('a microwave is NOT, however breakable',
    !isPowerDevice({ object_type: 'fixture', name: 'Polaris Executive Convection Unit', hp_max: 40 }));
  check('…nor a row of dryers', !isPowerDevice({ object_type: 'fixture', name: 'facing row of dryers', hp_max: 30 }));
  check('…nor a folding table', !isPowerDevice({ object_type: 'furniture', name: 'folding table', hp_max: 10 }));

  // An indestructible junction box is a content error, not a hum: the bed is for
  // a device that can be smashed to kill it, so no hp_max means no bed.
  check("a power device with no HP bar doesn't count", !isPowerDevice({ object_type: 'junction_box', hp_max: null }));
  check("and nothing at all doesn't throw", !isPowerDevice(null) && !isPowerDevice(undefined));

  // ── The dense sound tier ──────────────────────────────────────────────────
  const { footingFor, lockFamilyOf, TERRAIN_STEP, FLOOR_STEP } = await import('./index.js');
  await import('../../client/shared/procedural-sfx.js');
  const P = globalThis.ProceduralSFX;

  // THE ONE THAT KEEPS THE MAPPING HONEST. Terrain grows — this system does not
  // find out when it does, and an unmapped terrain is silently the wrong ground
  // under a whole region rather than an error anybody would notice. So the
  // catalog's own enum is the checklist.
  // tagCatalog is dual-mode and has no named exports — importing it for the side
  // effect is how every other consumer reads it.
  await import('../../client/shared/tagCatalog.js');
  const terrains = globalThis.TAG_CATALOG.terrain.options;
  const unmapped = terrains.filter(t => !TERRAIN_STEP[t]);
  check(`every one of the ${terrains.length} terrain values maps to a footing class${unmapped.length ? ` — missing: ${unmapped.join(', ')}` : ''}`,
    unmapped.length === 0);
  // …and every class either side names a real row in the generator's table.
  const classes = new Set([...Object.values(TERRAIN_STEP), ...Object.values(FLOOR_STEP), 'stone', 'boards']);
  const unknown = [...classes].filter(c => !P.FOOTSTEPS[c]);
  check(`every footing class exists in the FOOTSTEPS table${unknown.length ? ` — missing: ${unknown.join(', ')}` : ''}`,
    unknown.length === 0);

  // Outdoors reads terrain; indoors reads the authored floor. The fallback is the
  // point of the third case: an interior nobody has authored must still make a
  // sound, because silence is indistinguishable from the feature being broken.
  check('an outdoor tile is voiced by its terrain', footingFor({ flags: { terrain: 'marsh' } }) === 'marsh');
  check('an authored interior is voiced by its floor', footingFor({ flags: { is_interior: true, floor: 'tile' } }) === 'tile');
  check('an interior with NO floor falls back to boards, never to silence',
    footingFor({ flags: { is_interior: true } }) === 'boards');
  check('a building footprint with no terrain and no interior flag is pavement',
    footingFor({ flags: {} }) === 'stone');

  // The lock family comes off the door's own authored tag. Nothing new is
  // authored for sound, which is the whole reason doors were affordable.
  check('a lock family is read off the door\'s own tag',
    lockFamilyOf({ tags: { 'lock:hololock': {} } }) === 'hololock');
  check('an unlocked door has no family', lockFamilyOf({ tags: { unbreakable: true } }) === null);
  check("a door with no tags at all doesn't throw", lockFamilyOf({}) === null && lockFamilyOf(null) === null);

  // Every cue the two emitters can produce has to build a sound. A cue that
  // returns null is a silent door, and a silent door is exactly as informative
  // as no feature.
  const cues = [
    { action: 'footstep', surface: 'grass' },
    { action: 'door', surface: 'shoddy', state: 'open' },
    { action: 'door', surface: 'reinforced', state: 'close', powered: true },
    { action: 'lock', surface: 'hololock', state: 'lock' },
    { action: 'lock', surface: 'hololock', state: 'unlock' },
    { action: 'lock', surface: 'deadbolt', state: 'denied' },
  ];
  const dead = cues.filter(c => !P.buildActionCue({ ...c, seed: 1 })?.config?.layers?.length);
  check(`all ${cues.length} dense-tier cues build a sound${dead.length ? ` — dead: ${dead.map(c => c.action + '/' + c.state).join(', ')}` : ''}`,
    dead.length === 0);

  // Server and client rebuild the identical cue from the seed, or the room hears
  // a different footstep from the person taking it.
  const a = JSON.stringify(P.buildActionCue({ action: 'footstep', surface: 'gravel', seed: 99 }));
  const b = JSON.stringify(P.buildActionCue({ action: 'footstep', surface: 'gravel', seed: 99 }));
  check('a seeded step is reproducible', a === b);

  // A denied lock must not sound like one that worked — this is the only cue in
  // the game whose job is to carry a refusal to somebody who is not reading.
  const denied = JSON.stringify(P.buildActionCue({ action: 'lock', surface: 'hololock', state: 'denied', seed: 5 }));
  const opened = JSON.stringify(P.buildActionCue({ action: 'lock', surface: 'hololock', state: 'unlock', seed: 5 }));
  check("a refused lock doesn't sound like an opened one", denied !== opened);

  // ── Bearable for hours, and blended ───────────────────────────────────────
  //
  // This is the cue a player fires on nearly every input for as long as they
  // play, so these three are not polish — they are the difference between a
  // footstep system and a tapping noise nobody can switch off fast enough.

  // Alternating feet. Random jitter is heard as NOISE; an alternating pair is
  // heard as walking. If these two ever collapse to one sound, the cadence
  // becomes a loop and the whole thing starts grating within a minute.
  const left = JSON.stringify(P.buildActionCue({ action: 'footstep', surface: 'stone', foot: 0, seed: 4 }));
  const right = JSON.stringify(P.buildActionCue({ action: 'footstep', surface: 'stone', foot: 1, seed: 4 }));
  check('the two feet are audibly different at the same seed', left !== right);

  // Wetness blends the step INTO the rain rather than under it — a dry hard
  // surface gains a splash layer and loses some of its strike.
  const dry = P.buildActionCue({ action: 'footstep', surface: 'stone', wet: 0, seed: 4 });
  const soaked = P.buildActionCue({ action: 'footstep', surface: 'stone', wet: 1, seed: 4 });
  check('rain puts water on a hard surface', soaked.config.layers.length > dry.config.layers.length);
  // …and a surface that is already water cannot get wetter, or a marsh in a
  // downpour would double up on a splash it already has.
  const marshDry = JSON.stringify(P.buildActionCue({ action: 'footstep', surface: 'water', wet: 0, seed: 4 }));
  const marshWet = JSON.stringify(P.buildActionCue({ action: 'footstep', surface: 'water', wet: 1, seed: 4 }));
  check('an already-wet surface is unchanged by rain', marshDry === marshWet);

  // The tuning surface. These tables are the knobs, and they reach the dev panel
  // only by being registered — one missing row is a table nobody can tune.
  for (const id of ['proc:footsteps', 'proc:doors', 'proc:locks']) {
    check(`${id} is registered for the dev panel`, !!P.TABLE_IDS[id]);
  }

  // ── The library list routes answer from RAM ───────────────────────────────
  // /audio/songs is PUBLIC and the game client calls it on every AMP panel open,
  // so when it ran `SELECT *` it pulled 2.7MB of tracker patterns out of Neon per
  // open. The rows were already in the boot cache. What has to stay true is that
  // the cached answer is the SAME answer — every row, name-ordered, channels
  // intact — because the client filters on `channels.length` and a shape change
  // here empties the AMP rather than erroring.
  const { routeHandler } = await import('./index.js');
  const { query } = await import('../../server/models/db.js');

  const list = await routeHandler('/audio/songs', 'GET', null, null, {});
  const { rows: dbSongs } = await query('SELECT id, name FROM audio_songs');
  check('/audio/songs answers 200 from the cache', list?.status === 200 && Array.isArray(list.body));
  check('…with every song the table holds', list.body.length === dbSongs.length,
    `route ${list?.body?.length} vs db ${dbSongs.length}`);
  check('…name-ordered, as ORDER BY name was',
    list.body.every((r, i) => i === 0 || String(list.body[i - 1].name).localeCompare(String(r.name)) <= 0));
  check('…carrying the channels the client filters on',
    list.body.every(r => Array.isArray(r.channels)),
    list.body.filter(r => !Array.isArray(r.channels)).map(r => r.name).join(', '));

  // Same route shape for samples, where the invariant is the opposite one: the
  // cache holds SAMPLE_META_COLS and the base64 blob must NOT ride along, or a
  // list fetch becomes a 12MB download.
  const smp = await routeHandler('/audio/samples', 'GET', null, null, {});
  check('/audio/samples answers from the cache too', smp?.status === 200 && Array.isArray(smp.body));
  check('…and never carries the sample blob', smp.body.every(r => r.data === undefined),
    smp.body.filter(r => r.data !== undefined).map(r => r.name).join(', '));

  // ── A cue from another room says which room, and whether a door was shut ──
  // The client builds the far room's reverb from `room` and keeps top end for
  // an open way, so both have to arrive. Found on a real door, shut for the
  // check and put back as it was. Loudness 3, because at 1 a shut door's third
  // of a ninth is under the stop threshold and the next room hears nothing.
  {
    const { world, doorOnLink } = await import('../../server/engine/world.js');
    const { allExits } = await import('../../server/engine/exits.js');
    const { propagateAudio } = await import('../../server/engine/sounds.js');
    const { spaceFor } = await import('./index.js');
    let found = null;
    for (const zone of world.zones.values()) {
      for (const { dir, target } of allExits(zone)) {
        const door = doorOnLink(zone.id, dir, target);
        if (door && door.hp > 0 && world.zones.has(target)) { found = { zone, target, door }; break; }
      }
      if (found) break;
    }
    check('a door exists to test the propagation fields on', !!found);
    if (found) {
      const { zone, target, door } = found;
      const was = door.is_open;
      const hear = () => { const got = new Map(); propagateAudio(zone.id, { id: 'regress' }, 3, (z, m) => got.set(z, m)); return got; };
      try {
        door.is_open = false;
        const shut = hear();
        check('the origin\'s own message carries no distance fields',
          !('hops' in shut.get(zone.id)) && !('room' in shut.get(zone.id)) && !('shut' in shut.get(zone.id)));
        const beyond = shut.get(target);
        check('through a shut door: hops, the door, and the source room',
          beyond && beyond.hops >= 1 && beyond.room === spaceFor(zone), JSON.stringify(beyond && { hops: beyond.hops, shut: beyond.shut, room: beyond.room }));
        // An open route round may beat the door, so `shut` is only asserted when the cue came through it.
        if (beyond?.hops === 1) check('…counted as shut', beyond.shut === 1, `shut ${beyond.shut}`);
        door.is_open = true;
        const open = hear().get(target);
        check('through the same door open: no shut count', open && !open.shut, `shut ${open?.shut}`);
      } finally { door.is_open = was; }
    }
  }
  // ── The outside: weather and city beds (soundscape.js) ─────────────────────
  // Every bed is 'whole', so it starts silent until its loop gain arrives, and a recording in it
  // has a stand-in. The city never carries a horn.
  {
    const { world } = await import('../../server/engine/world.js'), { streetOf } = await import('../../server/engine/sounds.js'), isOutdoorZone = (id) => streetOf(id) === id;
    const { getZonePrecip } = await import('../../server/engine/environment.js'), { outsideBedsFor } = await import('./index.js');
    const { WEATHER_BEDS, CITY_BEDS, CITY_THEMES, LAND_BEDS, LAND_THEMES, landBedKeyFor, cityGainFor, cityBedKeyFor } = await import('./soundscape.js');
    check('open ground has a bed, by the hour and the season', [...LAND_THEMES.keys()].every((t) => LAND_BEDS[landBedKeyFor(t, 12)] && LAND_BEDS[landBedKeyFor(t, 23, 'winter')]) && !landBedKeyFor('indoors', 12));
    for (const [k, d] of Object.entries({ ...WEATHER_BEDS, ...CITY_BEDS, ...LAND_BEDS })) {
      const L = d.config.layers;
      check(`${k}: whole, so its loop gain moves every layer`, d.config.whole === true);
      check(`${k}: something always sounds`, L.some((l) => !l.alt && !l.sample));
      check(`${k}: every gain is a number`, L.every((l) => Number.isFinite(l.gain)) && (d.config.sparkle || []).every((s) => Number.isFinite(s.gain)));
    }
    // ⚠ what's SENT, for a real tile of each kind. The beds were all right and the street's never reached anybody: the
    // tile was dropped on the way to the lookup, and only the wind and the rain came through (2026-12-27)
    const beds = new Set([...Object.values(CITY_BEDS), ...Object.values(LAND_BEDS)].map((d) => d.id)), wet = (z) => getZonePrecip(z.id).precipRate > 0;
    for (const theme of ['city', ...LAND_THEMES.keys()]) {
      const z = [...world.zones.values()].find((q) => q.ambient_theme === theme && isOutdoorZone(q.id) && !q.flags?.is_building && (theme === 'city' || !wet(q)));
      if (!z) continue;
      const got = outsideBedsFor(z.id);
      check(`somebody on a ${theme} tile is sent its bed`, got.some((b) => beds.has(b.def.id) && b.gain > 0 && b.full == null), `${z.id}: ${got.map((b) => b.def.id)}`);
    }
    for (const [what, test, id] of [['the ash', (f) => f.terrain === 'ash', 'amb_land_ash'], ['the white flats', (f) => f.terrain === 'sinter', 'amb_land_vents'], ['the Thornwarren', (f) => f.ambient_pool === 'scarletwastes_tank_row', 'amb_land_camp']]) {
      const z = [...world.zones.values()].find((q) => q.ambient_theme === 'wasteland' && q.flags && test(q.flags) && isOutdoorZone(q.id) && !q.flags.building_type && !wet(q));
      if (z) check(`${what} has a bed of its own`, outsideBedsFor(z.id).some((b) => b.def.id.startsWith(id) && b.gain > 0), z.id);
    }
    const room = [...world.zones.values()].find((q) => !isOutdoorZone(q.id) && !q.flags?.open_sky && world.zones.get(q.flags?.world_exit_zone)?.ambient_theme === 'city');
    if (room) check('and in a room off it, both levels of it', outsideBedsFor(room.id).some((b) => beds.has(b.def.id) && b.full > 0 && b.gain < b.full), room.id);
    check('no horn in the city', !/horn|honk|siren/i.test(JSON.stringify(CITY_BEDS)));
    check('the city is a street theme', CITY_THEMES.has('city') && !CITY_THEMES.has('indoors') && !CITY_THEMES.has('wasteland'));
    check('the city is quieter at night', cityGainFor(3) < cityGainFor(13) && cityGainFor(23) < cityGainFor(13));
    check('the city has a bed for morning, day and night', cityBedKeyFor(6.5) === 'city_morning' && cityBedKeyFor(13) === 'city' && cityBedKeyFor(2) === 'city_night' && cityBedKeyFor(23) === 'city_night');
    check('each part of the day sounds different', new Set(['city_morning', 'city', 'city_night'].map((k) => JSON.stringify(CITY_BEDS[k].config.layers.filter((l) => l.sample).map((l) => l.sample)))).size === 3);
  }
};

