// AMBIENCE SMOKE: the zone beds (plugins/audio/soundscape.js) and the buildings round you (street-emitters.js).
//
//   node scripts/audio/ambience-smoke.mjs
//
// WHAT IT GUARDS:
//   • every kind of outdoor ground has a bed by day, dusk and night, and in winter one with no insects in it
//   • the recordings carry a bed: no synth layer is authored loud enough to bury them (the city's wash once sat 16 dB
//     over every recording in it, and all three parts of the day were the same noise)
//   • beds are wide, their one-shots land round you and not in your ear, and none has a horn or a siren in it
//   • a bed's struck one-shot is a new pitch each time it fires, its partials moving together, within the jitter
//   • each building kind's loop builds, is quiet, and has its own pitch by its tile; the same tile is always the same
//   • which are heard: the nearest, a few at most, never two of a kind side by side, not the building you're in, by the
//     hour; gutters only in the rain and trees only in a wind; nothing when you're shut in; and they stop
//   • the busiest street there can be, in a storm, stays inside what the engine gives loops
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import '../shapes/dom-stub.mjs';
import { tally, ROOT, loadEngine } from './stub-context.mjs';

const { check, done } = tally('audio:ambience');
const imp = (p) => import(pathToFileURL(join(ROOT, p)).href);
const S = await imp('plugins/audio/soundscape.js'), E = await imp('client/game/js/panels/street-emitters.js');

// ── the beds ──
for (const theme of S.LAND_THEMES.keys()) {
  const keys = [3, 6, 12, 19, 23].map((h) => S.landBedKeyFor(theme, h));
  check(`${theme}: a bed at every hour`, keys.every((k) => S.LAND_BEDS[k]), keys.join(' '));
  check(`${theme}: day, dusk and night are different`, new Set([12, 19, 23].map((h) => JSON.stringify(S.LAND_BEDS[S.landBedKeyFor(theme, h)].config))).size === 3);
  const chirps = (d) => d.config.layers.filter((l) => l.tremolo && l.waveform === 'sine').length;
  check(`${theme}: crickets at night, and none in winter`, chirps(S.LAND_BEDS[S.landBedKeyFor(theme, 23)]) > 0 && chirps(S.LAND_BEDS[S.landBedKeyFor(theme, 23, 'winter')]) === 0);
}
// the waste is several places, by its ground and by whose town it is
for (const [flags, kind] of [[{ terrain: 'ash' }, 'ash'], [{ terrain: 'hotspring' }, 'ash'], [{ terrain: 'sinter' }, 'vents'], [{ terrain: 'redrock' }, 'waste'], [{ terrain: 'redrock', ambient_pool: 'scarletwastes_tank_row' }, 'camp']]) {
  const keys = [12, 19, 23].map((h) => S.landBedKeyFor('wasteland', h, 'summer', flags));
  check(`${JSON.stringify(flags)} is ${kind}`, keys.every((k) => k.startsWith(kind + '_') && S.LAND_BEDS[k]) && new Set(keys.map((k) => JSON.stringify(S.LAND_BEDS[k].config))).size === 3, keys.join(' '));
}
check('and ground says nothing about a wood', S.landBedKeyFor('forest', 12, 'summer', { terrain: 'ash' }) === 'woods_day');
{ // every recording a bed's one-shots name is there
  const { FIELD } = await imp('client/shared/field-recordings.js'), ids = new Set(Object.values(FIELD).map((f) => f.id));
  check('each one-shot has its recordings', Object.values(S.LAND_BEDS).every((d) => d.config.sparkle.every((s) => s.layers.every((l) => !l.sample || ids.has(l.sample)))));
}
check('no land bed for a room or a street', !S.landBedKeyFor('indoors', 12) && !S.landBedKeyFor('city', 12));
const all = { ...S.CITY_BEDS, ...S.LAND_BEDS, ...S.WEATHER_BEDS };
check('every bed has an id of its own', new Set(Object.values(all).map((d) => d.id)).size === Object.keys(all).length);
// roughly how loud a noise layer comes out (LUFS), from the ones measured in a browser: a low band is mostly felt
const LOUD = { brown: 9, pink: -4, white: -2 };
for (const [k, d] of Object.entries({ ...S.CITY_BEDS, ...S.LAND_BEDS })) {
  const L = d.config.layers, rec = L.filter((l) => l.sample), synth = L.filter((l) => !l.sample && !l.alt);
  check(`${k}: two recordings at least, wide`, rec.length >= 2 && rec.every((l) => l.wide > 0));
  check(`${k}: the synth is under them`, synth.every((l) => l.noiseMix !== 1 || 20 * Math.log10(l.gain) + (LOUD[l.noise] ?? 0) < -13), synth.map((l) => l.gain).join(' '));
}
for (const [k, d] of Object.entries(all)) {
  const sp = d.config.sparkle || [];
  check(`${k}: outside, and whole`, d.config.outside === true && d.config.whole === true);
  check(`${k}: its one-shots are round you`, sp.every((s) => s.scatter && s.scatter.near >= 1 && s.scatter.far > s.scatter.near));
  check(`${k}: and well formed`, sp.every((s) => s.layers.length && s.layers.every((l) => Number.isFinite(l.gain)) && s.everyMin > 0 && s.everyMax >= s.everyMin && s.gain > 0));
  check(`${k}: no horn, no siren`, !/horn|honk|siren/i.test(JSON.stringify(d)));
}

// ── a struck one-shot over a bed ──
{
  const { A, nodes, timers } = loadEngine(), J = 0.25, EVERY = 7.531;   // (an odd wait, to know its timer by)
  const partials = [{ freq: 420, decay: 0.4, gain: 1 }, { freq: 1159, decay: 0.2, gain: 0.5 }];
  A.loopSound({ id: 'clank', category: 'environment', config: { layers: [{ waveform: 'noise', noiseMix: 1, gain: 0.1 }],
    sparkle: [{ everyMin: EVERY, everyMax: EVERY, prob: 1, duration: 0.3, jitter: J, layers: [{ gain: 0.3, modes: { hardness: 0.9, strike: 0, partials } }] }] } });
  const hits = [];
  for (let k = 0; k < 6; k++) {
    const t = timers.findLast((x) => Math.abs(x.ms - EVERY * 1000) < 1e-6), n = nodes.length;
    if (!t) break;
    t.fn();
    hits.push(nodes.slice(n).filter((x) => x.kind === 'osc').map((x) => x.frequency.value));
  }
  check('a struck one-shot fires, at both its partials', hits.length === 6 && hits.every((h) => h.length === 2), JSON.stringify(hits));
  check('and is a new pitch each time', new Set(hits.map((h) => h[0])).size === 6, JSON.stringify(hits));
  check('its partials move together, within the jitter', hits.every((h) => Math.abs(h[1] / h[0] - 1159 / 420) < 1e-9 && Math.abs(h[0] / 420 - 1) <= J), JSON.stringify(hits));
  check('and the bed\'s own copy is left alone', partials[0].freq === 420 && partials[1].freq === 1159);
}

// ── the buildings ──
const { A: AE } = loadEngine(), kinds = [...Object.keys(E.KINDS), 'gutter', 'trees'];
for (const kind of kinds) {
  const a = E.emitterCue(kind, 100), b = E.emitterCue(kind, 100), c = E.emitterCue(kind, 107);
  check(`${kind}: builds`, a.whole && a.layers.length > 0 && a.layers.every((l) => Number.isFinite(l.gain) && l.gain > 0) && (a.sparkle || []).every((s) => s.layers.every((l) => Number.isFinite(l.gain))));
  check(`${kind}: the same tile sounds the same`, JSON.stringify(a) === JSON.stringify(b));
  if (E.KINDS[kind] && !E.KINDS[kind].second && kind !== 'quay') check(`${kind}: another tile's is its own`, JSON.stringify(a) !== JSON.stringify(c));
  if (E.KINDS[kind]) check(`${kind}: there at some hour and never over full`, [...Array(24).keys()].some((h) => E.KINDS[kind].at(h) === 1) && [...Array(24).keys()].every((h) => E.KINDS[kind].at(h) >= 0 && E.KINDS[kind].at(h) <= 1));
}
const town = (types) => (x, y) => types[x + ',' + y] ? { bt: types[x + ',' + y] } : { road: 1, biome: 'urban' };
const names = (cell, o = {}, x = 0, y = 0) => E.emittersNear(cell, x, y, { hour: 12, ...o });
{
  const c = town({ '1,0': 'power', '0,2': 'laundromat', '3,3': 'bar', '9,9': 'foundry' });
  const l = names(c);
  check('the near ones, nearest first', l[0].kind === 'mains' && l.some((e) => e.kind === 'laundry') && !l.some((e) => e.kind === 'works'), l.map((e) => e.kind).join(' '));
  check('from the wall you\'re beside', Math.abs(l[0].at[0] - 0.67) < 0.01 && l[0].at[1] === 0);
  check('not the building you\'re in', !names(c, { own: [1, 0] }).some((e) => e.kind === 'mains'));
  check('a bar is a bar at night', names(town({ '1,0': 'bar' }), { hour: 22 })[0].level > names(town({ '1,0': 'bar' }), { hour: 11 })[0].level * 4);
  const nine = {}; for (let y = -1; y < 2; y++) for (let x = 1; x < 4; x++) nine[x + ',' + y] = 'foundry';
  const two = names(town(nine));
  check('a works over nine tiles is one works, or its two ends', two.length && two.length <= 2 && (two.length < 2 || Math.hypot(two[0].at[0] - two[1].at[0], two[0].at[1] - two[1].at[1]) >= 1.6), JSON.stringify(two.map((e) => e.at)));
  check('no gutter in the dry, some in the rain', !names(c).some((e) => e.kind === 'gutter') && names(c, { weather: 'rain' }).some((e) => e.kind === 'gutter'));
  const park = () => ({ biome: 'park' });
  check('trees in a wind and not without one', names(park, { windKph: 30 }).some((e) => e.kind === 'trees') && !names(park, { windKph: 2 }).length);
}
{
  // the busiest street: a building of every kind packed round you, at night, in a storm
  const types = Object.values(E.KINDS).flatMap((K) => K.types.split(' ')), c = (x, y) => (x || y ? { bt: types[Math.abs(x * 7 + y * 13) % types.length] } : { road: 1 });
  const l = names(c, { hour: 22, weather: 'storm', windKph: 60 });
  check('only so many at once', l.length <= 6 && names(c, { hour: 22, max: 3 }).length <= 3, String(l.length));
  let cost = l.reduce((n, e) => n + AE._cueCost(E.emitterCue(e.kind, e.seed), { position: [1, 0, 0] }), 0);
  for (const d of [S.WEATHER_BEDS.storm, S.WEATHER_BEDS.wind_gale, S.CITY_BEDS.city_wet]) cost += AE._cueCost(d.config, {});
  check('inside what loops are given, with half to spare', cost < 36 * 0.6 * 0.6, cost.toFixed(1));
}
{
  // played: started on their walls, moved with you, stopped when you're shut in
  const log = [], real = globalThis.AudioEngine, seat = await imp('client/game/js/panels/seat-audio.js');
  globalThis.AudioEngine = { loopSound: (d, o) => log.push(['on', d.id, o]), stopLoop: (id) => log.push(['off', id]), moveLoop: (id) => log.push(['move', id]), setLoopGain() {}, preloadSamples: () => Promise.resolve(), setListenerPose() {}, isLooping: () => true, loopState: () => 'on', setOutside() {} };
  seat.seatAudioFrame('foot', { acX: 0, acY: 0, heading: 0, ear: [0, 0, 0.1], contacts: [] }, 1e6);
  const N = E.createStreetEmitters(), c = town({ '1,0': 'power', '0,2': 'laundromat' }), at = (o, t) => N.frame({ cell: c, x: 0, y: 0, hour: 12, open: 1, blocked: () => 0, ...o }, t);
  at({}, 1000);
  check('they start, outside and on their wall', log.filter((e) => e[0] === 'on').length === 2 && log.every((e) => e[0] !== 'on' || (e[2].outside === true && e[2].whole && e[2].position)), JSON.stringify(log.map((e) => e.slice(0, 2))));
  log.length = 0; at({ x: 0.2 }, 1100);
  check('and move with you, not again', log.length === 2 && log.every((e) => e[0] === 'move'));
  log.length = 0; at({ open: 0.05 }, 1200);
  check('shut in, they stop', log.filter((e) => e[0] === 'off').length === 2 && !N.on.size);
  seat.seatAudioStop?.('foot');
  globalThis.AudioEngine = real;
}
done();
process.exit(process.exitCode || 0);
