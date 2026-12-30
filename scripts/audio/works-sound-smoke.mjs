// BLACKDAMP, HEARD (docs/proposals/blackdamp.md, client/game/js/panels/works-sound.js): the engine, the receivers, the pens,
// the cloak set, the lava and the tunnel.
//
//   node scripts/audio/works-sound-smoke.mjs
//
// WHAT IT GUARDS:
//   • every loop and one-shot renders, at a level that sits under a voice, with something in it a laptop can play
//   • the engine is heard two strokes to a turn, and not at all with the plant stopped; the lava doesn't mind
//   • a room further off is duller, by how many doorways away it is
//   • a copper room with its door shut has almost nothing in it, and leaving takes every loop with it
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { tally, ROOT } from './stub-context.mjs';
import { render } from './sfx-lint.mjs';
import { momentaryMax } from './loudness-lib.mjs';

const { check, done } = tally('audio:works');
const im = (p) => import(pathToFileURL(join(ROOT, p)).href);
const { LOOPS, TUNNEL, LEVER, chuff, roomsApart, createWorksSound } = await im('client/game/js/panels/works-sound.js');
const { LIVE_FORMS } = await im('client/game/js/panels/gl/works-live.js');

// ── the cues ──
const loud = async (layers, seconds, k = 1) => { const d = await render({ id: 'x', category: 'ambient', config: { duration: seconds, layers: layers.map((l) => ({ ...l, gain: l.gain * k })) } }); return { d, lu: momentaryMax(d, 48000), peak: d.reduce((m, v) => Math.max(m, Math.abs(v)), 0) }; };
// (what's left through a speaker that stops at 250 Hz)
const small = (d) => { let x1 = 0, y1 = 0; const a = 1 / (1 + 2 * Math.PI * 250 / 48000); let y = Float32Array.from(d); for (let p = 0; p < 4; p++) { x1 = y1 = 0; y = y.map((x) => { const v = a * (y1 + x - x1); x1 = x; y1 = v; return v; }); } return momentaryMax(y, 48000); };
for (const [form, K] of [...Object.entries(LOOPS), ['tunnel', { ...TUNNEL, gain: 0.8 }]]) {
  const m = await loud(K.layers, 2.5, K.gain);
  check(`${form} sits under a voice`, m.lu < -19 && m.lu > -34, `${m.lu.toFixed(1)} LUFS`);
  check(`${form} is there on a laptop`, small(m.d) > -46, `${small(m.d).toFixed(1)} LUFS over 250 Hz`);
  for (const [i, s] of (K.sparkle || []).entries()) { const q = await loud(s.layers, s.duration, s.gain * K.gain); check(`${form} one-shot ${i} is a detail in it`, q.lu > -50 && q.lu < m.lu + 9, `${q.lu.toFixed(1)} against ${m.lu.toFixed(1)}`); }
}
for (const e of [false, true]) { const m = await loud(chuff(e).config.layers, 0.6); check(`stroke ${e ? 'b' : 'a'} is at its level`, m.lu > -24 && m.lu < -16 && m.peak < 0.9, `${m.lu.toFixed(1)} LUFS, peak ${m.peak.toFixed(2)}`); }
for (const e of [false, true]) { const m = await loud(LEVER(e).config.layers, 2.6, 0.55); check(`the lever going ${e ? 'over' : 'back'} is the loudest thing in the room and no more`, m.lu > -28 && m.lu < -13 && m.peak < 0.9, `${m.lu.toFixed(1)} LUFS, peak ${m.peak.toFixed(2)}`); }
check('everything that moves has a sound but the lever\'s wall', [...LIVE_FORMS].every((f) => f === 'valvewall' || LOOPS[f]));

// ── the player ── two rooms and a third past them, a door apart each
const live = new Map(), shots = [];
globalThis.AudioEngine = {
  loopSound: (def, o) => live.set(def.id, { gain: o.gain, occ: o.occlusion ?? 0, at: o.position }), stopLoop: (id) => live.delete(id),
  setLoopGain: (id, g) => { if (live.has(id)) live.get(id).gain = g; }, moveLoop: (id, p, v, occ) => { if (live.has(id)) live.get(id).occ = occ; },
  setListenerPose: () => {}, setOutside: () => {},
  playSfx: (def, gain, o) => shots.push({ id: def.id, gain, occ: o.occlusion }),
};
const seat = await im('client/game/js/panels/seat-audio.js');
seat.seatAudioFrame('foot', { acX: 700, acY: 900, heading: 0, ear: [0, 0, 0], open: 0, weather: 'clear', contacts: [] }, 1000);
check('there\'s an ear to hear it with', !!seat.seatSpot(700, 900, 0));
const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const room = (zone, links, forms, cave = {}) => ({ zone, links, M: I, L: { spec: { cave }, world: (u, v, y) => [u / 16, v / 16, y / 16], placed: forms.map((form, i) => ({ form, id: form, u: i, v: 2, y0: 0 })) } });
const A = room('a', ['b'], ['steamengine', 'steamdrum']), B = room('b', ['a', 'c'], ['lavaglass']), C = room('c', ['b'], ['cloakset']), D = room('d', [], []), rooms = [A, B, C, D];
check('rooms are counted by the doorways between them', roomsApart(rooms, A, A) === 0 && roomsApart(rooms, A, B) === 1 && roomsApart(rooms, A, C) === 2 && roomsApart(rooms, A, D) === 3);
const S = createWorksSound(); let now = 1000, g = -0.3;
const step = (o = {}, turns = 0) => { now += 320; g -= turns * Math.PI * 2; S.frame({ rooms, room: A, gx: 700, gy: 900, eye: [700, 900, 0.1], g, run: 1, stopped: false, dead: false, ...o }, now); };
step(); step();
check('it starts what\'s near', ['works-a/steamengine', 'works-a/steamdrum', 'works-b/lavaglass', 'works-c/cloakset', 'works-tunnel'].every((k) => live.has(k)), [...live.keys()].join(' '));
check('each from where it stands, off the view\'s own middle', live.get('works-a/steamdrum')?.at?.every((v, i) => Math.abs(v - [1 / 16, 2 / 16, 1 / 16][i]) < 1e-9), JSON.stringify(live.get('works-a/steamdrum')?.at));
const occ = (k) => live.get('works-' + k)?.occ;
check('and the rock keeps more of it with every doorway', occ('a/steamengine') === 0 && occ('b/lavaglass') > 0.2 && occ('c/cloakset') > occ('b/lavaglass'));
shots.length = 0; for (let i = 0; i < 40; i++) step({}, 0.25);
check('ten turns of the crank is twenty strokes', shots.filter((q) => /chuff/.test(q.id)).length === 20, String(shots.length));
shots.length = 0; step({ stopped: true, run: 0 });
check('the lever is heard once', shots.filter((q) => /lever_stop/.test(q.id)).length === 1); step({ stopped: true, run: 0 }, 0.6); step({ stopped: true, run: 0 }, 0.6);
check('and with the plant stopped the engine says nothing', !live.has('works-a/steamengine') && !live.has('works-c/cloakset') && shots.length === 1, [...live.keys()].join(' ') + ' ' + shots.length);
check('but the lava does', live.get('works-b/lavaglass')?.gain > 0.5);
step({ dead: true }); step({ dead: true });
check('a copper room with its door shut has the engine in it, faintly, and that\'s all', [...live.keys()].join() === 'works-a/steamengine' && live.get('works-a/steamengine').gain < 0.2, JSON.stringify([...live]));
step(); S.stop();
check('leaving takes all of it', live.size === 0, [...live.keys()].join(' '));
done();
