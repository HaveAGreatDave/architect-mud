// POOL SMOKE: the sound doesn't cut out when a lot is playing.
//
//   node scripts/audio/pool-smoke.mjs
//
// Pure: the engine runs on the recording context in stub-context.mjs, on a clock this file moves by hand.
//
// WHAT IT GUARDS:
//   • one-shots never take a loop's slot, however many there are (the rain and the city used to go for good)
//   • a loop with no room, or one that's stolen, sleeps and comes back at the level and place it was given
//     meanwhile; one nobody can hear sleeps, and wakes when it's turned up
//   • what's playing stays inside the budget, a loud cue gets in over quiet ones, and nothing's built for a
//     sound nobody could hear
//   • a stolen voice is cut in a few hundredths of a second and unplugged, not left to its own release
//   • underruns bring the budget down and shed to it, and quiet seconds bring it back
//   • a param something slow moves is read once a block; one an audio-rate source goes into isn't
//   • the world's sounds have a compressor of their own, unity below its threshold
//   • two listener frames don't move each other's sounds
//   • an `outside` sound loses its top and its level indoors and nothing in the open, and nothing else does
//   • the air and a building in the way dull a positioned sound
//   • a room's reverb follows its size and softness by Sabine's formula
//   • a wide bed is two of the recording either side; grains keep coming and stop
import { loadEngine, tally, downstream } from './stub-context.mjs';

const { check, done } = tally('audio:pool');
let T = 1000;   // ms, the page's clock
Object.defineProperty(globalThis, 'performance', { value: { now: () => T }, configurable: true, writable: true });
const last = (p) => { const l = p.log.filter((e) => e.type !== 'cancel').at(-1); return l ? l.value : p.value; };
const near = (a, b, tol = 0.02) => Math.abs(a - b) <= tol * Math.max(1, Math.abs(b));
// the page and the sound card, both moved on `s` seconds, a quarter of a second at a time
const go = (E, s) => { for (let i = 0; i < Math.ceil(s * 4); i++) { T += 250; E.ctx.currentTime += 0.25; E.A._tend(); } };
const layer = (o = {}) => ({ waveform: 'triangle', freq: 200, adsr: { a: 0.01, d: 0.1, s: 0.8, r: 2 }, gain: 0.5, ...o });
const heavy = () => ({ layers: Array.from({ length: 4 }, (_, i) => layer({ waveform: 'sawtooth', freq: 100 + i, vibrato: { rate: 5, depth: 6 }, filter: { type: 'lowpass', freq: 900 }, drive: i ? 0 : 0.4 })) });
const bed = (id, o = {}) => ({ id, category: 'ambient', priority: 2, config: { layers: [layer({ waveform: 'noise', noiseMix: 1 })], ...(o.config || {}) }, ...o });

// ── one-shots and loops don't share ─────────────────────────────────────────
{
  const E = loadEngine(), { A } = E;
  A.loopSound(bed('rain'), { whole: true, gain: 0.6 });
  A.loopSound({ ...bed('hum'), priority: 0 });
  for (let i = 0; i < 300; i++) A.playSfx({ id: 'hit' + i, category: 'sfx', priority: 9, config: { duration: 3, layers: [layer()] } });
  const st = A._voiceStats();
  check('300 loud one-shots leave both loops playing', A._loops().every((l) => l.live), JSON.stringify(A._loops()));
  check('the one-shots stole from each other instead', st.stolen > 0 && st.slept === 0, JSON.stringify(st));
  check('no more one-shots than their slots', st.live - 2 <= st.shots, `${st.live - 2} of ${st.shots}`);
}

// ── a loop is never lost ────────────────────────────────────────────────────
{
  const E = loadEngine(), { A } = E, n = A._voiceStats().loops + 5;
  for (let i = 0; i < n; i++) A.loopSound(bed('car' + i), { whole: true, gain: 0.5, position: [3, 0, 0], ref: 1 });
  const L = A._loops();
  check('more loops than there are slots: all of them are kept', L.length === n && n === [...Array(n).keys()].filter((i) => A.isLooping('car' + i)).length);
  check('and some are asleep', L.some((l) => !l.live), `${L.filter((l) => !l.live).length} asleep`);
  const sleeper = L.find((l) => !l.live).id;
  check('a sleeping positioned loop still says where it is', A.loopState(sleeper)?.model === 'asleep' && A.loopState(sleeper).closed === false);
  A.setLoopGain(sleeper, 0.9);
  A.moveLoop(sleeper, [1, 0, 0]);
  // half the others end
  for (const l of L.filter((x) => x.live).slice(0, Math.ceil(n / 2))) A.stopLoop(l.id);
  const from = E.nodes.length;
  go(E, 2);
  check('it wakes when there is room', A._loops().find((l) => l.id === sleeper)?.live === true);
  const made = E.nodes.slice(from), pan = made.find((x) => x.kind === 'panner3d' && near(x.positionX.value, 1));
  check('where it was moved to while it slept', !!pan, made.filter((x) => x.kind === 'panner3d').map((x) => x.positionX.value).join());
  check('at the level it was given while it slept', made.some((x) => x.kind === 'gain' && x.gain.log[0]?.value === 0.9));
  check('fading up from nothing', made.some((x) => x.kind === 'gain' && x.gain.log[0]?.value === 0 && x.gain.log[1]?.type === 'ramp' && x.gain.log[1].value === 1));
  A.stopLoop(sleeper);
  check('stopped is gone', !A.isLooping(sleeper));
}
{
  const E = loadEngine(), { A } = E;
  A.loopSound(bed('quiet'), { whole: true, gain: 0.5 });
  A.setLoopGain('quiet', 0);
  go(E, 3);
  check('a loop turned right down stays ready for a while', A._loops()[0].live);
  go(E, 4);
  check('then sleeps', !A._loops()[0].live && A.isLooping('quiet'));
  check('and costs nothing', A._voiceStats().load.loops < 1e-6, String(A._voiceStats().load.loops));
  A.setLoopGain('quiet', 0.7);
  check('turned up, it is back at once', A._loops()[0].live && A._loops()[0].level === 0.7);
}
{
  // the nearer of two is the one that plays
  const E = loadEngine(), { A } = E, n = A._voiceStats().loops;
  for (let i = 0; i < n + 1; i++) A.loopSound(bed('t' + i), { whole: true, gain: 1, position: [i === n ? 60 : 20, 0, 0], ref: 1 });
  check('the furthest is the one asleep', A._loops().filter((l) => !l.live).every((l) => l.heard <= 0.06));
  const s = A._loops().find((l) => !l.live).id;
  A.moveLoop(s, [1, 0, 0]);
  go(E, 3);
  check('come close, it takes the place of one further off', A._loops().find((l) => l.id === s).live);
}

// ── the budget ──────────────────────────────────────────────────────────────
{
  const E = loadEngine(), { A } = E;
  for (let i = 0; i < 200; i++) A.playSfx({ category: 'sfx', priority: 5, config: { duration: 5, ...heavy() } });
  let st = A._voiceStats();
  check('heavy cues stop at the budget, not at the slots', st.load.shots <= st.load.budget && st.live < st.shots, JSON.stringify(st.load));
  A.playSfx({ category: 'sfx', priority: 2, config: { duration: 1, ...heavy() } });
  check('a cue that matters less is dropped', A._voiceStats().dropped === st.dropped + 1);
  const from = E.nodes.length;
  check('one nobody could hear builds nothing', A.playSfx({ category: 'sfx', priority: 9, config: { duration: 1, layers: [layer()] } }, 1, { position: [9e5, 0, 0], ref: 1 }) === null && E.nodes.length === from && A._voiceStats().unheard === 1);
  for (let i = 0; i < 60; i++) A.loopSound({ id: 'l' + i, priority: 3, category: 'ambient', config: heavy() });
  st = A._voiceStats();
  check('loops keep to their share', st.load.loops <= st.load.budget * 0.6 + 1e-9 && st.load.loops > 0, JSON.stringify(st.load));
}

// ── a stolen voice is cut ───────────────────────────────────────────────────
{
  const E = loadEngine(), { A } = E, n = A._voiceStats().shots;
  const from = E.nodes.length;
  A.playSfx({ category: 'sfx', priority: 1, config: { duration: 9, layers: [layer({ adsr: { a: 0.01, d: 0.1, s: 1, r: 6 } })] } });
  const cut = E.nodes.slice(from).find((x) => x.kind === 'gain' && x.out.some((o) => o.dst === A._graph().buses.sfx.slider[0]));
  check('a voice goes through a cut of its own', !!cut);
  const ended = E.timers.at(-1);   // the one that gives its slot back when it's over
  E.timers.length = 0;
  for (let i = 0; i < n; i++) A.playSfx({ category: 'sfx', priority: 5, config: { duration: 1, layers: [layer()] } });
  const off = cut.gain.log.at(-1);
  check('stolen, it is down in hundredths of a second', off.type === 'target' && off.value === 0 && off.tc <= 0.02, JSON.stringify(off));
  for (const t of E.timers) if (t.ms < 200) t.fn();
  check('and unplugged', cut.out.length === 0);
  const live = A._voiceStats().live;
  ended.fn();
  check('its own ending, come late, frees nobody else\'s slot', A._voiceStats().live === live, `${live} to ${A._voiceStats().live}`);
}

// ── running dry ─────────────────────────────────────────────────────────────
{
  const E = loadEngine(), { A } = E;
  E.ctx.playbackStats = { underrunDuration: 0 };
  go(E, 2);
  for (let i = 0; i < 200; i++) A.playSfx({ category: 'sfx', priority: 5, config: { duration: 90, ...heavy() } });
  const was = A._voiceStats();
  E.ctx.playbackStats.underrunDuration += 0.05;
  go(E, 1.25);
  check('one small gap is let go', A._voiceStats().load.k === was.load.k && A._voiceStats().live === was.live);
  go(E, 5);
  for (let i = 0; i < 3; i++) { E.ctx.playbackStats.underrunDuration += 0.01; go(E, 5); }
  check('and so is one every five seconds', A._voiceStats().load.k === was.load.k, JSON.stringify(A._voiceStats().load));
  for (let i = 0; i < 2; i++) { E.ctx.playbackStats.underrunDuration += 0.05; go(E, 1.25); }
  const now = A._voiceStats();
  check('two running bring the budget down', now.load.k < was.load.k, JSON.stringify(now.load));
  check('and sheds to it', now.shed > 0 && now.load.shots <= now.load.budget && now.live < was.live, `${was.live} to ${now.live}`);
  check('fewer HRTF panners too', A._spatialStats().cap < 6, String(A._spatialStats().cap));
  for (let i = 0; i < 20; i++) { E.ctx.playbackStats.underrunDuration += 0.2; go(E, 1); }
  check('never to nothing', A._voiceStats().load.k >= 0.3 && A._voiceStats().live > 0, JSON.stringify(A._voiceStats().load));
  go(E, 80);
  check('and quiet seconds bring it back', A._voiceStats().load.k === 1, String(A._voiceStats().load.k));
}
{
  // a big gap doesn't wait for a second one; and a light mix is never cut, whatever the machine's doing
  const run = (n, gap, times) => {
    const E = loadEngine(), { A } = E;
    E.ctx.playbackStats = { underrunDuration: 0 };
    go(E, 2);
    for (let i = 0; i < n; i++) A.playSfx({ category: 'sfx', priority: 5, config: { duration: 90, ...heavy() } });
    for (let i = 0; i < times; i++) { E.ctx.playbackStats.underrunDuration += gap; go(E, 1.25); }
    return A._voiceStats();
  };
  check('a big gap cuts at once', run(200, 0.2, 1).load.k < 1);
  const light = run(2, 0.2, 20);
  check('a light mix is left alone while the machine struggles', light.load.k === 1 && light.shed === 0 && light.live === 2, JSON.stringify(light.load));
}
{
  // no playbackStats: the context's clock falling behind the page's says the same
  const E = loadEngine(), { A } = E;
  go(E, 2);
  for (let i = 0; i < 200; i++) A.playSfx({ category: 'sfx', priority: 5, config: { duration: 90, ...heavy() } });
  for (let i = 0; i < 6; i++) { T += 250; E.ctx.currentTime += 0.2; A._tend(); }
  check('a clock that falls behind counts as a gap', A._voiceStats().load.k < 1, JSON.stringify(A._voiceStats().load));
}

// ── slow params ─────────────────────────────────────────────────────────────
{
  const E = loadEngine(), { A } = E;
  // the stub's params have no automationRate, so give them one to be set
  const mk = E.ctx.createOscillator.bind(E.ctx), mf = E.ctx.createBiquadFilter.bind(E.ctx);
  E.ctx.createOscillator = () => { const n = mk(); n.detune.automationRate = 'a-rate'; n.frequency.automationRate = 'a-rate'; return n; };
  E.ctx.createBiquadFilter = () => { const n = mf(); n.detune.automationRate = 'a-rate'; n.frequency.automationRate = 'a-rate'; return n; };
  const made = (config) => { const at = E.nodes.length; A.playSfx({ category: 'sfx', config: { duration: 1, layers: [config] } }); return E.nodes.slice(at); };
  let N = made(layer({ vibrato: { rate: 5, depth: 8 }, filter: { type: 'lowpass', freq: 800 }, fm: { ratio: 2, index: 1 } }));
  check('vibrato is read once a block', N.some((n) => n.kind === 'osc' && n.detune.automationRate === 'k-rate'));
  check('a filter\'s cutoff in cents too', N.find((n) => n.kind === 'filter').detune.automationRate === 'k-rate');
  check('FM is not: it goes into the frequency at audio rate', N.filter((n) => n.kind === 'osc').every((n) => n.frequency.automationRate === 'a-rate'));
  N = made(layer({ filter: { type: 'lowpass', freq: 800 }, mods: [{ id: 'm', type: 'lfo', rate: 120, to: [{ param: 'filter.cutoff', amount: 900 }] }] }));
  check('nor a filter with a 120 Hz source in it', N.find((n) => n.kind === 'filter').detune.automationRate === 'a-rate');
}

// ── the world's compressor ──────────────────────────────────────────────────
{
  const { A } = loadEngine(), G = A._graph(), C = G.glue, g = G.glueSet;
  check('the compressor feeds its trim, and that the master', C.out.length === 1 && C.out[0].dst === G.glueTrim && G.glueTrim.out[0].dst === G.master);
  // the makeup the spec's compressor adds, from its own params
  const full = C.threshold.value + (0 - C.threshold.value) / C.ratio.value, makeup = Math.pow(1 / Math.pow(10, full / 20), 0.6);
  check('the trim cancels the makeup, so a quiet mix is untouched', Math.abs(G.glueTrim.gain.value * makeup - 1) < 1e-9);
  check('a cue at full level loses under 1 dB', (0 - 1 - g.threshold) * (1 - 1 / g.ratio) * 0.5 < 1);
  for (const b of ['music', 'tv', 'ui', 'voice']) check(`${b} doesn't go through it`, !downstream(G.buses[b].duck[0]).has(C));
}

// ── two maps, one head ──────────────────────────────────────────────────────
{
  const { A, nodes } = loadEngine();
  A.setListenerPose({ pos: [0, 0, 0], fwd: [0, 1, 0], up: [0, 0, 1], metresPerUnit: 17.86 });
  A.setListenerPose({ pos: [3, 4, 1.6], fwd: [1, 0, 0], up: [0, 0, 1], metresPerUnit: 1 }, 'room');
  A.playSfx({ category: 'sfx', config: { layers: [layer()] } }, 1, { position: [0, 2, 0] });
  const world = nodes.filter((n) => n.kind === 'panner3d').at(-1);
  A.playSfx({ category: 'sfx', config: { layers: [layer()] } }, 1, { position: [5, 4, 1.6], frame: 'room' });
  const room = nodes.filter((n) => n.kind === 'panner3d').at(-1);
  check('each is placed by its own frame', near(world.positionZ.value, -2) && near(room.positionZ.value, -2) && near(room.positionX.value, 0), `${world.positionZ.value} ${room.positionZ.value}`);
  A.setListenerPose({ pos: [3, 4, 1.6], fwd: [-1, 0, 0], up: [0, 0, 1], metresPerUnit: 1 }, 'room');
  check('turning in the room turns the room\'s', near(last(room.positionZ), 2));
  check('and not the street\'s', world.positionZ.log.length === 1);
}

// ── the outside ─────────────────────────────────────────────────────────────
{
  const { A, nodes } = loadEngine(), G = A._graph();
  A.loopSound({ ...bed('wx'), config: { ...bed('wx').config, outside: true, whole: true } });
  A.playSfx({ category: 'sfx', config: { layers: [layer()] } }, 1, { outside: true, position: [1, 1, 0] });
  check('one path a bus, shared', G.outs.size === 2, [...G.outs.keys()].join());
  const amb = G.outs.get('ambient:bus');
  check('in the open it changes nothing', near(amb.gain.gain.value, 1) && amb.lps.every((f) => f.frequency.value >= 19000));
  check('two poles either side of a wall: 24 dB an octave', amb.lps.length === 2 && amb.lps[0].out[0].dst === amb.lps[1]);
  A.setOutside(0);
  const shut = [...G.outs.values()].every((o) => last(o.gain.gain) <= 0.3 && o.lps.every((f) => last(f.frequency) <= 400));
  check('a shut room takes the top and 12 dB off all of it', shut);
  A.setOutside(1, { view: true });
  check('a view on a balcony puts it back, whatever the server said', near(last(amb.gain.gain), 1) && A.outsideOpen() === 1);
  A.setOutside(null, { view: true });
  check('and the server\'s word stands again when the view goes', A.outsideOpen() === 0);
  const from = nodes.length;
  A.playSfx({ category: 'sfx', config: { layers: [layer()] } });
  check('a sound in the room with you is untouched', !nodes.slice(from).some((n) => downstream(n).has(G.outs.get('sfx:bus').input)));
  let up = 0, ok = true;
  for (let o = 0; o <= 1.001; o += 0.1) { const x = A.outsideShape(o); ok &&= x.freq > up; up = x.freq; }
  check('more open is always brighter', ok);
}

// ── air and walls ───────────────────────────────────────────────────────────
{
  const { A, nodes } = loadEngine();
  A.setListenerPose({ pos: [0, 0, 0], fwd: [0, 1, 0], up: [0, 0, 1], metresPerUnit: 1 });
  const cut = (at, o = {}) => { const from = nodes.length; const h = A.playSfx({ category: 'sfx', config: { layers: [layer()] } }, 1, { position: at, ref: 200, air: 1, ...o }); return { h, f: nodes.slice(from).find((n) => n.kind === 'filter') }; };
  const [a, b, c] = [2, 60, 250].map((m) => cut([0, m, 0]).f.frequency.value);
  check('the further off, the duller', a > 16000 && b < 12000 && b > 6000 && c < 4500, [a, b, c].map(Math.round).join());
  const w = cut([0, 20, 0], { occlusion: 0 }), open = w.f.frequency.value;
  w.h.move([0, 20, 0], null, 1);
  check('a building in the way takes the top off', last(w.f.frequency) < 900 && open > 9000, `${open} to ${last(w.f.frequency)}`);
}

// ── a sound that lands when it's told to ────────────────────────────────────
{
  const { A, nodes, ctx } = loadEngine();
  ctx.currentTime = 5;
  const from = nodes.length;
  A.playSfx({ category: 'sfx', config: { duration: 0.1, layers: [layer()] } }, 0.5, { at: 0.04 });
  check('`at` starts it that many seconds on', nodes.slice(from).some((n) => n.kind === 'osc' && near(n.started, 5.04, 1e-6)));
}

// ── rooms by size ───────────────────────────────────────────────────────────
{
  const { A } = loadEngine();
  const rt = (o) => A.spaceOf(A.roomShape(o)).seconds;
  const flat = { w: 6, d: 5, h: 2.8, absorb: 0.24 };
  const V = 6 * 5 * 2.8, SA = 2 * (30 + 6 * 2.8 + 5 * 2.8);   // the areas Sabine's formula wants, worked out here
  check('the tail is Sabine\'s', near(rt(flat), 0.161 * V / (SA * 0.24), 0.02), String(rt(flat)));
  check('a bigger room rings longer', rt({ ...flat, w: 30, d: 30, h: 9 }) > rt(flat) * 2);
  check('a softer one shorter', rt({ ...flat, absorb: 0.5 }) < rt(flat));
  const n = A.roomShape(flat);
  A.setRoom(flat);
  check('setRoom takes the size itself', A._graph().roomOverride === n);
  check('its impulse has the walls in it', A.spaceOf(n).early.length === 6 && A._impulse(n).length > 0);
  check('and the named rooms are still the named rooms', !A.spaceNames().some((x) => x.startsWith('shape:')));
  for (let i = 0; i < 40; i++) A.roomShape({ w: 3 + i, d: 4, h: 3 });
  check('old ones are let go, never the one you\'re in', A.spaceOf(n) !== null && A.spaceOf(A.roomShape({ w: 3, d: 4, h: 3 })) !== null);
}

// ── recordings made wide, and in grains ─────────────────────────────────────
{
  globalThis.fetch = async () => ({ ok: true, json: async () => ({ data: 'data:audio/mpeg;base64,AAAA' }) });
  const E = loadEngine(), { A, ctx, nodes, timers } = E;
  ctx.decodeAudioData = async () => ctx.createBuffer(1, 48000 * 12, 48000);
  await A.preloadSamples(['smp_x']);
  let from = nodes.length;
  A.loopSound({ id: 'w', category: 'ambient', config: { layers: [{ sample: 'smp_x', loop: [1, 11], wide: 0.8, gain: 0.5 }] } });
  const src = nodes.slice(from).filter((n) => n.kind === 'buffersrc'), pans = nodes.slice(from).filter((n) => n.kind === 'panner').map((p) => p.pan.value).sort();
  check('wide: two stretches, one either side', src.length === 2 && pans[0] === -0.8 && pans[1] === 0.8, pans.join());
  check('half a loop apart', near(Math.abs(src[0].offset - src[1].offset), 5, 0.001), src.map((s) => s.offset).join());
  from = nodes.length; timers.length = 0;
  A.loopSound({ id: 'g', category: 'ambient', config: { layers: [{ sample: 'smp_x', grain: { every: 0.1, size: 0.4, spread: 1, from: 2, to: 9 }, gain: 0.5 }] } });
  const grains = () => nodes.slice(from).filter((n) => n.kind === 'buffersrc');
  const first = grains().length;
  check('grains: laid down ahead of the clock', first >= 5 && grains().every((s) => s.offset >= 2 && s.offset <= 9), String(first));
  ctx.currentTime += 0.5;
  timers.filter((t) => t.ms > 300 && t.ms < 500).forEach((t) => t.fn());
  check('and they keep coming', grains().length > first);
  A.stopLoop('g');
  const was = grains().length;
  ctx.currentTime += 1; timers.filter((t) => t.ms > 300 && t.ms < 500).forEach((t) => t.fn());
  check('until it stops', grains().length === was);
}
done();
