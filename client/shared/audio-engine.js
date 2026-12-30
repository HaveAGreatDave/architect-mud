/**
 * SIREN — Sources, Index, Resonance, Envelopes & Noise.
 *
 * The synthesizer: music, SFX and ambience synthesized in-browser, plus recordings as `sample` layers.
 * Separate from the text "Sound" system (server/engine/sounds.js); never merge them.
 * `Index` is the FM modulation index.
 *
 * ⚠ Grepping "SIREN" misleads: the word also means the emergency/dive siren
 * elsewhere. Search buildLayer, layer.fm, voices, busFor.
 * ⚠ ORACLE (the voice, further down) never calls buildLayer. It shares
 * driveCurve, the noise buffer, the resonators, the buses and the mod sources
 * (buildMods, on VOICE_MOD_TARGETS) only, so an FM feature added here doesn't
 * reach the voice, and the reverse. Keep what they share free of either one's
 * internals: ORACLE may one day ship on its own.
 *
 * Attaches to globalThis so it works as a classic <script> (devpanel) and in
 * the ESM game client. The server decides when things play (plugins/audio/).
 */
(function (global) {

  const NOTE_INDEX = {
    C: 0, 'C#': 1, 'Db': 1, D: 2, 'D#': 3, 'Eb': 3,
    E: 4, F: 5, 'F#': 6, 'Gb': 6, G: 7, 'G#': 8, 'Ab': 8,
    A: 9, 'A#': 10, 'Bb': 10, B: 11, 'Cb': 11,
  };

  function noteToFreq(note) {
    if (note == null || note === 'R' || note === '') return null;
    if (typeof note === 'number') return note;
    const m = /^([A-G][#b]?)(-?\d+)$/.exec(String(note).trim());
    if (!m) return null;
    const semitone = NOTE_INDEX[m[1]];
    if (semitone === undefined) return null;
    const octave = parseInt(m[2], 10);
    const midi = (octave + 1) * 12 + semitone;
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  let ctx = null;
  let _rendering = 0;   // > 0 while renderSfx or renderSong builds into an offline context
  let masterGain, musicGain, sfxGain, ambientGain, tvGain, uiGain;
  let _noiseBuffer = null;
  let _settings = { enabled: true, music: true, sfx: true, tv: true, npcVoices: true, sibyl: false, masterVolume: 0.40, musicVolume: 0.7, sfxVolume: 0.9, ambientVolume: 0.3, tvVolume: 0.6, voiceVolume: 0.8, muteWhenHidden: true };
  let _hiddenDucked = false;
  let _monoNode = null, _mono = false;
  let echoNodes = null; // global master-bus echo send (weed): { wet, delay, fb }

  // Brickwall limiter at about -1 dBFS. The compressor adds makeup gain of
  // (1 / fullRangeGain) ^ 0.6 (per spec); _limitTrim takes it back off so the
  // chain is unity below the threshold.
  const LIMIT = { threshold: -1, knee: 0, ratio: 20, attack: 0.001, release: 0.1 };
  const LIMIT_FULL_RANGE_DB = LIMIT.threshold + (0 - LIMIT.threshold) / LIMIT.ratio;
  const LIMIT_MAKEUP = Math.pow(1 / Math.pow(10, LIMIT_FULL_RANGE_DB / 20), 0.6);
  let _limiter = null, _limitTrim = null;

  // The world's sounds (sfx and ambient) are held together before the master: 4 to 1 over -3 dB, so a street
  // full of traffic or a gunfight presses on itself. Without it the sum went into the limiter, which turned
  // the music, the speech and the interface down with it. One cue at full level loses under 1 dB.
  const GLUE = { threshold: -3, knee: 0, ratio: 4, attack: 0.004, release: 0.18 };
  const GLUE_MAKEUP = Math.pow(1 / Math.pow(10, (GLUE.threshold - GLUE.threshold / GLUE.ratio) / 20), 0.6);
  const GLUED = new Set(['sfx', 'ambient']);
  let _glue = null, _glueTrim = null;
  const _busOut = (name) => (GLUED.has(name) ? _glue : masterGain);

  // Each bus: slider gain (_applyGains only) then duck gain (duck() only), so
  // neither overwrites the other. A cue with its own `send` uses lazy dry/wet
  // copies of the chain whose gains follow the originals.
  // see docs/systems-procedural-audio.md#the-mix-limiter-ducks-noise-filters-sends-and-rooms
  const BUS_NAMES = ['music', 'sfx', 'ambient', 'tv', 'ui', 'voice'];
  // Music and ui are dry: Read Aloud on ui has to be understood.
  // voice: other players (proximity voice), a little of the room on them.
  const BUS_SEND = { sfx: 1, ambient: 1, tv: 0.45, voice: 0.35 };
  const buses = {};   // name -> { slider: [GainNode], duck: [GainNode], paths: {} }

  // tv sub-gains (voice, fx) for setTvBalance. Category 'tv' goes straight to the bus.
  let tvVoiceGain = null, tvFxGain = null;
  const _tvBalance = { voice: 1, fx: 1 };
  const _tvSubs = { voice: [], fx: [] };

  function _busPath(name, kind) {
    const b = buses[name];
    if (b.paths[kind]) return b.paths[kind];
    const slider = ctx.createGain();
    const dk = ctx.createGain();
    slider.gain.value = b.slider[0].gain.value;
    dk.gain.value = b.duck[0].gain.value;
    slider.connect(dk).connect(kind === 'wet' ? reverbSend : _busOut(name));
    b.slider.push(slider);
    b.duck.push(dk);
    b.paths[kind] = slider;
    _applyGains();
    _duckSchedule(name);
    return slider;
  }

  function ensureContext() {
    if (ctx) return ctx;
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return null;
    // The buffer is the browser's smallest unless an earlier session kept running dry (_learnBuffer).
    try { const s = _savedBuffer(); ctx = s > 0 ? new AC({ latencyHint: s }) : new AC(); } catch { ctx = new AC(); }
    masterGain = ctx.createGain();
    _limiter = ctx.createDynamicsCompressor();
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) _limiter[k].value = LIMIT[k];
    _limitTrim = ctx.createGain();
    _limitTrim.gain.value = 1 / LIMIT_MAKEUP;
    masterGain.connect(_limiter).connect(_limitTrim);
    // Mono downmix after the limiter: an explicit 1-channel gain sums L+R, and
    // the destination spreads it back to both outputs.
    _monoNode = ctx.createGain();
    _monoNode.channelCount = 1;
    _monoNode.channelCountMode = 'explicit';
    _monoNode.channelInterpretation = 'speakers';
    _monoNode.connect(ctx.destination);
    _limitTrim.connect(_mono ? _monoNode : ctx.destination);
    _glue = ctx.createDynamicsCompressor();
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release']) _glue[k].value = GLUE[k];
    _glueTrim = ctx.createGain();
    _glueTrim.gain.value = 1 / GLUE_MAKEUP;
    _glue.connect(_glueTrim).connect(masterGain);
    for (const name of BUS_NAMES) {
      const slider = ctx.createGain();
      const dk = ctx.createGain();
      slider.connect(dk).connect(_busOut(name));
      buses[name] = { slider: [slider], duck: [dk], paths: {}, holds: [] };
    }
    musicGain = buses.music.slider[0];
    sfxGain = buses.sfx.slider[0];
    ambientGain = buses.ambient.slider[0];
    tvGain = buses.tv.slider[0];
    uiGain = buses.ui.slider[0];
    tvVoiceGain = ctx.createGain();
    tvFxGain = ctx.createGain();
    tvVoiceGain.connect(tvGain);
    tvFxGain.connect(tvGain);
    _tvSubs.voice.push(tvVoiceGain);
    _tvSubs.fx.push(tvFxGain);
    buildReverb();
    _applyGains();
    loadRetro(ctx);
    Speech.loadWorklet(ctx);   // early, so the first line isn't on the fallback
    return ctx;
  }

  // Broadcast voice and effects levels (dB) inside the one TV slider.
  function setTvBalance({ voiceDb = 0, fxDb = 0 } = {}) {
    _tvBalance.voice = dbToGain(voiceDb);
    _tvBalance.fx = dbToGain(fxDb);
    if (!ctx) return;
    const t = ctx.currentTime;
    for (const k of ['voice', 'fx']) for (const g of _tvSubs[k]) g.gain.setTargetAtTime(_tvBalance[k], t, 0.02);
  }

  const dbToGain = (db) => Math.pow(10, (db || 0) / 20);

  //   const h = duck(['sfx', 'ambient'], -9, { attack: 0.05, hold: 2, release: 0.4 });
  // Without `hold` the duck stays until h.release(). `at` is context time.
  // Overlapping ducks: a bus sits at the deepest active hold, scheduled as
  // AudioParam events (no timers).
  function duck(names, dB = -9, { attack = 0.05, hold = null, release = 0.4, at = null } = {}) {
    const c = ensureContext();
    if (!c) return { release() {} };
    const list = (names === 'all' ? BUS_NAMES : Array.isArray(names) ? names : [names]).filter(n => buses[n]);
    const start = Math.max(c.currentTime, at ?? c.currentTime);
    const h = {
      gain: dbToGain(Math.min(0, dB)), start,
      end: hold != null ? start + attack + Math.max(0, hold) : Infinity,
      attack: Math.max(0.005, attack), release: Math.max(0.005, release),
    };
    for (const n of list) { buses[n].holds.push(h); _duckSchedule(n); }
    return {
      release(when) {
        const t = Math.max(c.currentTime, when ?? c.currentTime);
        if (h.end <= t) return;
        h.end = Math.max(h.start, t);
        for (const n of list) _duckSchedule(n);
      },
    };
  }

  function _duckSchedule(name) {
    const b = buses[name];
    if (!b) return;
    const now = ctx.currentTime;
    const levelAt = (holds, t) => {
      let lvl = 1, win = null;
      for (const h of holds) if (h.start <= t && t < h.end && h.gain < lvl) { lvl = h.gain; win = h; }
      return { lvl, win };
    };
    // From the holds, not the param: a hold released this instant still counts.
    const before = levelAt(b.holds, now - 1e-6);
    b.holds = b.holds.filter(h => h.end > now);
    const pts = [...new Set([now, ...b.holds.map(h => Math.max(now, h.start)), ...b.holds.map(h => h.end).filter(Number.isFinite)])]
      .sort((a, z) => a - z);
    for (const g of b.duck) {
      const p = g.gain;
      // No anchor value: a running target continues from where it has got to.
      p.cancelScheduledValues(now);
      let prev = before.lvl, prevWin = before.win;
      for (const t of pts) {
        const { lvl, win } = levelAt(b.holds, t);
        if (Math.abs(lvl - prev) > 1e-6) {
          // Down: new hold's attack. Up: released hold's release.
          const tc = lvl < prev ? (win?.attack ?? 0.05) : (prevWin?.release ?? 0.4);
          p.setTargetAtTime(lvl, t, tc / 3);
        }
        prev = lvl; prevWin = win || prevWin;
      }
    }
  }

  // Reverb: a send (dry path untouched) with generated impulse responses.
  // see docs/systems-procedural-audio.md#the-room-the-wall-and-the-drive
  let reverbNode = null, reverbSend = null, _space = null;
  const _irCache = new Map();

  // seconds: tail length · damp 0..1: how fast the top dies · pre: pre-delay ms
  // (reads as size) · wet: send level. Outdoor isn't zero: a hard zero sounds
  // like a vacuum.
  const SPACES = {
    outdoor:  { seconds: 0.30, damp: 0.75, pre: 2,  wet: 0.05 },
    street:   { seconds: 0.55, damp: 0.55, pre: 9,  wet: 0.11 },
    room:     { seconds: 0.45, damp: 0.80, pre: 5,  wet: 0.14 },
    hall:     { seconds: 1.30, damp: 0.35, pre: 14, wet: 0.22 },
    stone:    { seconds: 2.60, damp: 0.22, pre: 20, wet: 0.30 },
    tunnel:   { seconds: 2.10, damp: 0.88, pre: 11, wet: 0.34 },
    metal:    { seconds: 0.70, damp: 0.10, pre: 4,  wet: 0.26 },
    // `slap`: one reflection off the stands: ms after the sound, level against
    // the tail's peak, and the extra ms the right ear waits.
    ballpark: { seconds: 0.18, damp: 0.60, pre: 3,  wet: 0.16, slap: { ms: 120, level: 1.0, spread: 7 } },
  };

  // A ROOM BY ITS SIZE. `w`, `d`, `h` in metres and `absorb` (0 bare tile .. 1 padded): the tail is Sabine's
  // (0.161 V / A seconds to -60 dB) and the first reflection off each wall is at its own distance, so a
  // bathroom, a flat and a hangar don't share three presets. Sizes go to half a metre, so walking about in
  // one room is one impulse. Returns the space's name, for setRoom.
  const SHAPE_KEEP = 10;
  const _shapes = [];
  function roomShape({ w = 5, d = 5, h = 2.8, absorb = 0.2 } = {}) {
    const half = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round((Number(v) || 0) * 2) / 2));
    const W = half(w, 1, 80), D = half(d, 1, 80), H = half(h, 2, 40), A = Math.round(Math.max(0.03, Math.min(0.9, Number(absorb) || 0.2)) * 50) / 50;
    const name = `shape:${W}:${D}:${H}:${A}`;
    if (SPACES[name]) return name;
    const rt = Math.max(0.12, Math.min(3.2, 0.161 * W * D * H / (2 * (W * D + W * H + D * H) * A)));
    // you're never stood in the exact middle, or the walls' echoes arrive together and whistle
    const walls = [0.38 * W, 0.62 * W, 0.44 * D, 0.56 * D, 1.6, Math.max(0.4, H - 1.6)];
    SPACES[name] = {
      seconds: rt, damp: Math.max(0.15, Math.min(0.9, 0.3 + A * 1.6)), pre: Math.max(1, Math.min(35, 1000 * Math.min(W, D) / 343)),
      wet: Math.max(0.08, Math.min(0.32, 0.09 + 0.085 * rt)),
      early: walls.map((m) => ({ ms: 2000 * m / 343, level: (1 - A) / (1 + m) })),
    };
    _shapes.push(name);
    if (_shapes.length > SHAPE_KEEP) for (const old of _shapes.filter((n) => n !== _space && n !== _roomOverride && n !== name).slice(0, _shapes.length - SHAPE_KEEP)) {
      _shapes.splice(_shapes.indexOf(old), 1); delete SPACES[old]; _irCache.delete(old);
    }
    return name;
  }

  function buildReverb() {
    reverbNode = ctx.createConvolver();
    reverbSend = ctx.createGain();
    reverbSend.gain.value = 0;
    // From each bus's DUCK output, so a ducked bus ducks its reverb too.
    buses.sfx.duck[0].connect(reverbSend);
    buses.ambient.duck[0].connect(reverbSend);
    // The TV is a speaker in your room, at a reduced send.
    // ⚠ `uiGain` is deliberately NOT here. See busFor.
    const tvSend = ctx.createGain();
    tvSend.gain.value = BUS_SEND.tv;
    buses.tv.duck[0].connect(tvSend).connect(reverbSend);
    const voiceSend = ctx.createGain();
    voiceSend.gain.value = BUS_SEND.voice;
    buses.voice.duck[0].connect(voiceSend).connect(reverbSend);
    reverbSend.connect(reverbNode).connect(masterGain);
    _applySpace(_roomOverride || _zoneSpace || 'outdoor', { instant: true });
  }

  // the convolver a voice's own reverb (its 'verb') goes through, one per destination (Speech, V.verb)
  const _voiceVerbs = new Map();
  function voiceVerb(c, dest) {
    let cv = _voiceVerbs.get(dest);
    if (!cv) { cv = c.createConvolver(); cv.buffer = impulseFor('hall'); cv.connect(dest); _voiceVerbs.set(dest, cv); }
    return cv;
  }
  function impulseFor(name) {
    const cached = _irCache.get(name);
    if (cached) return cached;
    const s = SPACES[name] || SPACES.room;
    const sr = ctx.sampleRate;
    const len = Math.max(1, Math.floor(sr * s.seconds));
    const pre = Math.floor(sr * (s.pre / 1000));
    // A slap-back is ~20 ms of damped noise; a click reads as a fault.
    const slapLen = Math.floor(sr * 0.02);
    const slapAt = s.slap ? Math.floor(sr * ((s.slap.ms + (s.slap.spread || 0)) / 1000)) + slapLen : 0;
    const buf = ctx.createBuffer(2, Math.max(len + pre, slapAt), sr);
    // Separate noise per channel (else it's mono). Seeded from the name so the
    // space gate reads one fixed impulse.
    let seed = 0x9E37;
    for (let i = 0; i < name.length; i++) seed = Math.imul(seed ^ name.charCodeAt(i), 16777619);
    const rand = _rng(seed);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      const damp = 1 - s.damp;   // one-pole coefficient: lower damp = darker tail
      for (let i = 0; i < len; i++) {
        const t = i / len;
        // Exponential: a linear fade reads as a gate closing.
        const env = Math.pow(1 - t, 2.2);
        lp += damp * ((rand() * 2 - 1) - lp);
        d[pre + i] = lp * env;
      }
      if (s.early) {
        // the walls: a 0.7 ms burst each, against the tail's peak, one a little later in the other ear
        let peak = 0;
        for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
        const n = Math.max(2, Math.floor(sr * 0.0007));
        s.early.forEach((e, j) => {
          const at = Math.floor(sr * (e.ms / 1000) * (1 + (ch ? 0.02 : 0) * (j % 2 ? 1 : -1)));
          for (let i = 0; i < n; i++) if (at + i < d.length) d[at + i] += (peak || 1) * 2.2 * e.level * (j % 2 ? -1 : 1) * Math.pow(1 - i / n, 2);
        });
      }
      if (s.slap) {
        // Scaled against the tail's own peak, so `level` is damping-independent.
        let peak = 0;
        for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
        const at = Math.floor(sr * ((s.slap.ms + (ch ? s.slap.spread || 0 : 0)) / 1000));
        const burst = new Float32Array(slapLen);
        let sp = 0, top = 0;
        for (let i = 0; i < slapLen; i++) {
          sp += damp * ((rand() * 2 - 1) - sp);
          burst[i] = sp * Math.pow(1 - i / slapLen, 2);
          top = Math.max(top, Math.abs(burst[i]));
        }
        const k = (peak || 1) * s.slap.level / (top || 1);
        for (let i = 0; i < slapLen; i++) d[at + i] += burst[i] * k;
      }
    }
    _irCache.set(name, buf);
    return buf;
  }

  // The source room's reverb: one convolver per (bus, room), shared by every
  // cue from it (pan and wall filters sit before the send, so sharing is
  // safe). LRU, capped at three. The listener's own room never gets one.
  const SOURCE_ROOM_CAP = 3;
  const _sourceRooms = new Map();   // 'sfx:stone' -> { input, conv }
  function sourceRoomInput(bus, space) {
    const key = bus + ':' + space;
    const hit = _sourceRooms.get(key);
    if (hit) { _sourceRooms.delete(key); _sourceRooms.set(key, hit); return hit.input; }
    if (_sourceRooms.size >= SOURCE_ROOM_CAP) {
      const [oldKey, old] = _sourceRooms.entries().next().value;
      old.input.disconnect(); old.conv.disconnect();
      _sourceRooms.delete(oldKey);
    }
    const input = ctx.createGain();
    const conv = ctx.createConvolver();
    conv.buffer = impulseFor(space);
    // Into the bus, not the master: the slider and ducks still apply.
    input.connect(conv).connect(busFor(bus));
    _sourceRooms.set(key, { input, conv });
    return input;
  }

  // `instant` is for boot; otherwise crossfade (a one-frame swap clicks).
  // setSpace is the zone's room (server); setRoom(name) from a view wins until
  // setRoom(null).
  let _zoneSpace = 'outdoor', _roomOverride = null;
  function setSpace(name, opts = {}) {
    _zoneSpace = name;
    if (_roomOverride) return;
    _applySpace(name, opts);
  }
  function setRoom(name, opts = {}) {
    // a room's size and softness in place of a name: roomShape
    if (name && typeof name === 'object') name = roomShape(name);
    _roomOverride = name && SPACES[name] ? name : null;
    _applySpace(_roomOverride || _zoneSpace, opts);
  }
  function _applySpace(name, { instant = false, wet = null } = {}) {
    const c = ensureContext();
    if (!c || !reverbNode) return;
    const key = SPACES[name] ? name : 'room';
    const s = SPACES[key];
    const target = wet != null ? wet : s.wet;
    if (_space === key && wet == null) return;
    _space = key;
    // A buffer swap can't be ramped, so the send is ducked through it.
    const t = c.currentTime;
    if (instant) {
      reverbNode.buffer = impulseFor(key);
      reverbSend.gain.setValueAtTime(target, t);
      return;
    }
    reverbSend.gain.cancelScheduledValues(t);
    reverbSend.gain.setValueAtTime(reverbSend.gain.value, t);
    reverbSend.gain.linearRampToValueAtTime(0, t + 0.08);
    setTimeout(() => {
      if (_space !== key || !reverbNode) return;   // a later room already won
      reverbNode.buffer = impulseFor(key);
      const t2 = ctx.currentTime;
      reverbSend.gain.cancelScheduledValues(t2);
      reverbSend.gain.setValueAtTime(0, t2);
      reverbSend.gain.linearRampToValueAtTime(target, t2 + 0.25);
    }, 90);
  }

  // Seeded: WAV exports and sample-reading checks (hockey-smoke) must be reproducible.
  function getNoiseBuffer() {
    if (_noiseBuffer) return _noiseBuffer;
    const c = ensureContext();
    const length = c.sampleRate * 2;
    const buf = c.createBuffer(1, length, c.sampleRate);
    const data = buf.getChannelData(0);
    let s = 0x2545f491;
    for (let i = 0; i < length; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; data[i] = (s >>> 0) / 2147483648 - 1; }
    _noiseBuffer = buf;
    return buf;
  }

  // Retro stage (`config.retro: { rate, bits }`), relative to the cue's full scale `ref`.
  // see docs/amp-format.md#retro-stage-sfx
  // The hold needs the worklet (audio-retro-worklet.js); without it bits alone go
  // through a WaveShaper staircase, so a cue never goes silent.
  const _SELF_SRC = (typeof document !== 'undefined' && document.currentScript && document.currentScript.src) || '';
  let _retroUrl = _SELF_SRC ? new URL('audio-retro-worklet.js', _SELF_SRC).href : '';
  const _retroState = new WeakMap();   // context -> true (ready) | false (unavailable) | Promise
  function loadRetro(c) {
    if (!c || !c.audioWorklet || !_retroUrl) return Promise.resolve(false);
    if (_retroState.has(c)) return Promise.resolve(_retroState.get(c));
    const p = c.audioWorklet.addModule(_retroUrl).then(() => { _retroState.set(c, true); return true; },
      (e) => { _retroState.set(c, false); console.warn('[audio] retro stage unavailable:', e && e.message); return false; });
    _retroState.set(c, p);
    return p;
  }
  const _stairCurves = new Map();
  function stairCurve(bits) {
    const b = Math.max(2, Math.min(16, bits | 0));
    let c = _stairCurves.get(b);
    if (c) return c;
    // Many points per step: a WaveShaper interpolates, so a coarse curve is a slope.
    const n = 8192, q = Math.pow(2, b - 1);
    c = new Float32Array(n);
    for (let i = 0; i < n; i++) { const x = (i / (n - 1)) * 2 - 1; c[i] = (x >= 0 ? Math.floor(x * q + 0.5) : -Math.floor(-x * q + 0.5)) / q; }
    _stairCurves.set(b, c);
    return c;
  }
  // Returns the node the layers connect to. `until` (context time) keeps the
  // worklet up across gaps between layers.
  function retroStage(c, retro, config, dest, until) {
    const rate = +retro.rate || 0, bits = +retro.bits || 0;
    if (!(rate > 0 || bits > 0)) return dest;
    const layers = Array.isArray(config.layers) && config.layers.length ? config.layers : [config];
    // A driven layer comes out at tanh's level, at the drive driveCurve rounds to.
    const amp = (l) => {
      const g = Math.abs(l.gain ?? 1);
      if (!(l.drive > 0)) return g;
      const k = 1 + (Math.round(Math.min(1, l.drive) * 20) / 20) * 24;
      return Math.tanh(k * g) / Math.tanh(k);
    };
    const ref = Math.max(1e-3, +retro.ref || layers.reduce((s, l) => s + amp(l), 0));
    let mid = null;
    if (_retroState.get(c) === true && typeof global.AudioWorkletNode === 'function') {
      mid = new global.AudioWorkletNode(c, 'siren-retro', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
        channelCount: 1, channelCountMode: 'explicit', processorOptions: { rate, bits, until: until || 0 } });
    } else if (bits > 0) {
      mid = c.createWaveShaper();
      mid.curve = stairCurve(bits);
    } else return dest;
    const pre = c.createGain(), post = c.createGain();
    pre.gain.value = 1 / ref; post.gain.value = ref;
    pre.connect(mid).connect(post).connect(dest);
    return pre;
  }

  // Layer noise: 8 s stereo white/pink/brown, normalised to white's RMS, with a
  // seamless loop. getNoiseBuffer stays for engineNodes(). Each layer starts at
  // its own seeded offset, or two layers in a cue phase; `noiseSeed` pins it.
  const NOISE_SECONDS = 8;
  const NOISE_COLOURS = ['white', 'pink', 'brown'];
  const NOISE_RMS = 1 / Math.sqrt(3);   // uniform white on ±1
  const _noiseColours = new Map();

  function _rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  let _noiseOffsetRng = _rng(0x51BE);

  function noiseBuffer(colour) {
    const key = NOISE_COLOURS.includes(colour) ? colour : 'white';
    if (_noiseColours.has(key)) return _noiseColours.get(key);
    const c = ensureContext();
    const sr = c.sampleRate;
    const n = sr * NOISE_SECONDS;
    const fade = Math.floor(sr * 0.05);
    const buf = c.createBuffer(2, n, sr);
    for (let ch = 0; ch < 2; ch++) {
      const r = _rng(0xA11CE + NOISE_COLOURS.indexOf(key) * 101 + ch * 7);
      const raw = new Float32Array(n + fade);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
      for (let i = 0; i < raw.length; i++) {
        const w = r() * 2 - 1;
        if (key === 'pink') {
          // Paul Kellett's filter, as ORACLE's speechNoise uses.
          b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.96900 * b2 + w * 0.1538520; b3 = 0.86650 * b3 + w * 0.3104856;
          b4 = 0.55000 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.0168980;
          raw[i] = b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362;
          b6 = w * 0.115926;
        } else if (key === 'brown') {
          // A leaky integrator, so it can't wander off into DC.
          br = (br + 0.02 * w) / 1.02;
          raw[i] = br;
        } else raw[i] = w;
      }
      const d = buf.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = raw[i];
      // Equal-power crossfade of the run past the end into the start.
      for (let i = 0; i < fade; i++) {
        const th = (Math.PI / 2) * (i / fade);
        d[i] = raw[i] * Math.sin(th) + raw[n + i] * Math.cos(th);
      }
      let sum = 0;
      for (let i = 0; i < n; i++) sum += d[i] * d[i];
      const g = NOISE_RMS / Math.sqrt(sum / n || 1);
      for (let i = 0; i < n; i++) d[i] *= g;
    }
    _noiseColours.set(key, buf);
    return buf;
  }

  function noiseOffset(layer) {
    if (Number.isFinite(layer.noiseSeed)) return _rng(layer.noiseSeed)() * NOISE_SECONDS;
    return _noiseOffsetRng() * NOISE_SECONDS;
  }

  // Audio pushed before the first user gesture would be dropped; onUnlock defers it.
  let _unlocked = false;
  const _unlockWaiters = [];

  function _markUnlocked() {
    if (_unlocked) return;
    _unlocked = true;
    while (_unlockWaiters.length) {
      try { _unlockWaiters.shift()(); } catch { /* one bad waiter shouldn't block the rest */ }
    }
  }

  function onUnlock(fn) {
    if (_unlocked || (ctx && ctx.state === 'running')) { fn(); return; }
    _unlockWaiters.push(fn);
  }

  function init() {
    const c = ensureContext();
    if (c && c.state === 'suspended') c.resume().then(_markUnlocked, () => { /* still gesture-blocked */ });
    else if (c) _markUnlocked();
    return c;
  }

  function _masterTarget() {
    if (_hiddenDucked) return 0;
    return _settings.enabled ? (_settings.masterVolume ?? 1) : 0;
  }

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      const shouldDuck = document.hidden && _settings.muteWhenHidden;
      if (shouldDuck === _hiddenDucked) return;
      _hiddenDucked = shouldDuck;
      masterGain.gain.setTargetAtTime(_masterTarget(), ctx.currentTime, 0.05);
    });

    // One-shot gesture unlock (mobile).
    function _unlockAudio() {
      ensureContext();
      if (ctx && ctx.state === 'suspended') ctx.resume().then(_markUnlocked, () => { /* still gesture-blocked */ });
      else _markUnlocked();
      document.removeEventListener('touchstart', _unlockAudio, true);
      document.removeEventListener('click',      _unlockAudio, true);
    }
    document.addEventListener('touchstart', _unlockAudio, true);
    document.addEventListener('click',      _unlockAudio, true);
  }

  function _applyGains() {
    if (!ctx) return;
    const t = ctx.currentTime;
    masterGain.gain.setTargetAtTime(_masterTarget(), t, 0.02);
    const level = {
      music: _settings.music ? _settings.musicVolume : 0,
      // The world's buses stay shut while the client says no world is on screen (the login).
      sfx: !_worldHeld && _settings.sfx ? _settings.sfxVolume : 0,
      ambient: _worldHeld ? 0 : (_settings.ambientVolume ?? 0.5),
      tv: _settings.tv ? _settings.tvVolume : 0,
      // Follows the sfx slider but never the sfx routing.
      ui: _settings.sfx ? _settings.sfxVolume : 0,
      // Other players' voices (panels/voice.js). Shut on the login like the world.
      voice: _worldHeld ? 0 : (_settings.voiceVolume ?? 0.8),
    };
    // Only the slider gains. The duck gains after them belong to duck().
    for (const name of BUS_NAMES) for (const g of buses[name].slider) g.gain.setTargetAtTime(level[name], t, 0.02);
  }

  let _worldHeld = false;
  function holdWorld(on) {
    on = !!on;
    if (on === _worldHeld) return;
    _worldHeld = on;
    if (ctx) _applyGains();
  }

  function applyVolumeSettings(settings) {
    const had = _settings.sibyl;
    _settings = { ..._settings, ...(settings || {}) };
    // switched on in play: fetch the voice now, so the next line has it (at boot the first line does)
    if (ctx && _settings.sibyl && had === false) Speech.loadSibyl();
    if (ctx) _applyGains();
  }

  // Usually called before the context exists; ensureContext() wires the choice.
  function setMonoAudio(on) {
    on = !!on;
    if (on === _mono) return;
    _mono = on;
    if (!ctx || !_limitTrim || !_monoNode) return;
    try { _limitTrim.disconnect(); } catch { /* nothing connected yet */ }
    _limitTrim.connect(on ? _monoNode : ctx.destination);
  }

  // The bus a category plays on, by name: tv_voice and tv_fx are the tv bus.
  function busName(category) {
    if (category === 'tv' || category === 'tv_voice' || category === 'tv_fx') return 'tv';
    if (category === 'ambient' || category === 'music' || category === 'ui' || category === 'voice') return category;
    return 'sfx';
  }

  // ── THE OUTSIDE, FROM WHERE YOU ARE ──────────────────────────────────────
  // Weather, traffic, birds and the sea ask for `outside: true` (a send option, or `config.outside` on a bed
  // the server sends), and reach their bus through two lowpasses and a gain that everything outside shares.
  // `open` is how much of the outside gets to you: 1 in the street or on a balcony, which changes nothing; 0 in
  // a shut room, where a wall takes 12 dB off all of it and the rest of what's over 300 Hz at 24 dB an octave.
  // The server says which kind of place it is (setOutside(open)); a 3-D view that knows where the windows and
  // doors are says better (`{ view: true }`) and wins until it says null.
  // see docs/systems-procedural-audio.md#the-outside-from-indoors
  // (`outside: 'loud'` for what's made to carry, a siren or a clap of thunder: a wall takes less off it)
  const OUTSIDE = { shut: 300, open: 20000, wall: 0.24, loudShut: 850, loudWall: 0.36 };
  const _outs = new Map();   // 'ambient:bus' -> { input, lps, gain }
  let _outZone = 1, _outView = null;
  const outsideOpen = () => _outView ?? _outZone;
  function outsideShape(open, loud = false) {
    const o = Math.max(0, Math.min(1, open)), shut = loud ? OUTSIDE.loudShut : OUTSIDE.shut, wall = loud ? OUTSIDE.loudWall : OUTSIDE.wall;
    return { freq: shut * Math.pow(OUTSIDE.open / shut, o), gain: wall * Math.pow(1 / wall, Math.sqrt(o)) };
  }
  function _outsideVia(at, dest, loud) {
    const key = loud ? at + ':loud' : at, had = _outs.get(key);
    if (had) return had.input;
    const { freq, gain } = outsideShape(outsideOpen(), loud);
    const top = Math.min(freq, ctx.sampleRate * 0.45);
    const lps = [0, 1].map(() => { const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = -3.01; _slow(f.frequency); f.frequency.value = top; return f; });
    const g = ctx.createGain();
    g.gain.value = gain;
    lps[0].connect(lps[1]).connect(g).connect(dest);
    _outs.set(key, { input: lps[0], lps, gain: g, loud });
    return lps[0];
  }
  // `tau` seconds: a door is quick, walking away from a window is as long as the walk
  function setOutside(open, { view = false, tau = 0.18 } = {}) {
    const was = outsideOpen(), v = open == null ? null : Math.max(0, Math.min(1, Number(open) || 0));
    if (view) _outView = v; else _outZone = v ?? 1;
    const now = outsideOpen();
    if (!ctx || Math.abs(now - was) < 0.004) return;
    const t = ctx.currentTime;
    for (const o of _outs.values()) {
      const { freq, gain } = outsideShape(now, o.loud), top = Math.min(freq, ctx.sampleRate * 0.45);
      for (const f of o.lps) f.frequency.setTargetAtTime(top, t, Math.max(0.01, tau));
      o.gain.gain.setTargetAtTime(gain, t, Math.max(0.01, tau));
    }
  }

  // A cue with its own reverb `send`: the bus's dry copy plus `send` into its wet copy.
  function cueBus(category, send, outside = false) {
    const via = outside && ctx ? (kind, node) => _outsideVia(category + ':' + kind, node, outside === 'loud') : (kind, node) => node;
    const dest = busFor(category);
    if (!(Number.isFinite(send) && send >= 0) || !ctx) return via('bus', dest);
    const name = busName(category);
    const sub = category === 'tv_voice' ? 'voice' : category === 'tv_fx' ? 'fx' : null;
    const entry = (kind) => {
      if (!sub) return _busPath(name, kind);
      const key = sub + '_' + kind;
      const b = buses.tv;
      if (b.paths[key]) return b.paths[key];
      const g = ctx.createGain();
      g.gain.value = _tvBalance[sub];
      g.connect(_busPath('tv', kind));
      _tvSubs[sub].push(g);
      b.paths[key] = g;
      return g;
    };
    const cue = ctx.createGain();
    cue.connect(via('dry', entry('dry')));
    if (send > 0) {
      const s = ctx.createGain();
      s.gain.value = send;
      cue.connect(s).connect(via('wet', entry('wet')));
    }
    return cue;
  }

  function busFor(category) {
    if (category === 'tv_voice') return tvVoiceGain;
    if (category === 'tv_fx') return tvFxGain;
    if (category === 'tv') return tvGain;
    if (category === 'ambient') return ambientGain;
    if (category === 'music') return musicGain;
    // ⚠ The accessibility bus (Read Aloud) MUST stay dry. sfx volume, own node
    // so it bypasses the reverb send.
    if (category === 'ui') return uiGain;
    if (category === 'voice') return buses.voice.slider[0];
    return sfxGain;
  }

  // ── TV mute ───────────────────────────────────────────────────────────────
  // The mute button on every TV set. One switch for every set, for this page only (never saved):
  // it silences what comes out of a television, not the TV slider's bus, because NPCs speak on
  // that bus too. What a TV plays: speech on the 'tv' and 'scene' channels, sfx and loops of the
  // tv categories, and anything a caller tags `{ tv: true }` (playSfx) or asks
  // `engineNodes(category, { tv: true })` for (the rink's effects and crowd ride sfx and ambient).
  let _tvMute = false;
  const _tvGates = new Map();          // category -> gain into that bus, for engineNodes
  const _tvLoopGates = new Set();      // one gain per playing tv loop
  const _isTvCat = (category) => category === 'tv' || category === 'tv_fx' || category === 'tv_voice';
  function _tvGate(category) {
    let g = _tvGates.get(category);
    if (!g) { g = ctx.createGain(); g.gain.value = _tvMute ? 0 : 1; g.connect(busFor(category)); _tvGates.set(category, g); }
    return g;
  }
  function setTvMuted(on) {
    on = !!on;
    if (on === _tvMute) return;
    _tvMute = on;
    if (ctx) {
      const t = ctx.currentTime;
      for (const g of [..._tvGates.values(), ..._tvLoopGates]) g.gain.setTargetAtTime(on ? 0 : 1, t, 0.02);
    }
    if (on) { Speech.cancel('tv'); Speech.cancel('scene'); }
    try { window.dispatchEvent(new CustomEvent('tv-mute', { detail: { muted: on } })); } catch { /* no window (gates) */ }
  }

  // Voice pool with priority stealing.
  // ⚠ MAX_VOICES must stay above MAX_CHANNELS: a tracker step takes a voice per
  // channel, and equal-priority stealing would let a song and a fight evict
  // each other. see docs/systems-procedural-audio.md#the-voice-pool
  //
  // One-shots and loops have slots of their own and never take each other's. They shared 32, a bed sits at the
  // bottom of the priorities, and so a busy street stole the rain, the city and every car's engine and nothing
  // started them again: that was the sound cutting out.
  const MAX_SHOTS = 64, MAX_LOOPS = 40, MAX_VOICES = MAX_SHOTS + MAX_LOOPS;
  const MAX_CHANNELS = 16; // tracker songs play at most 16 channels; extras are ignored
  const voices = new Array(MAX_VOICES).fill(null); // {priority, rank, cost, startedAt, stop()} | null

  // Counters, because a dropped cue is silent. Read with _voiceStats().
  const vstat = { played: 0, stolen: 0, dropped: 0, peak: 0, slept: 0, woken: 0, unheard: 0, shed: 0 };

  // ── WHAT THE AUDIO THREAD CAN CARRY ──
  // Slots don't stop it running dry: 60 plain voices are nothing and 60 modulated ones are most of a core, and
  // past that every sound breaks up at once. So a voice has a cost, in per cent of a core, and there's a budget.
  // The costs are measured (an OfflineAudioContext in Chrome 156, 2026-12-27): a filter or an oscillator with
  // something patched into it is several plain ones, and an HRTF panner is five equal-power ones.
  const COST = { base: 0.05, osc: 0.05, noise: 0.05, sample: 0.05, filter: 0.05, moved: 0.06, fm: 0.12, shaper: 0.54, comp: 0.54, band: 0.045,
    phaser: 0.5, chorus: 0.2, echo: 0.1, tremolo: 0.06, mode: 0.06, hrtf: 0.3, panner: 0.06, grain: 0.35, retro: 0.4 };
  function layerCost(l) {
    if (!l || l.mute) return 0;
    if (l.modes) return COST.base + COST.mode * Math.min(8, l.modes.partials?.length || 4);
    let c = COST.base;
    if (l.sample) c += l.grain ? COST.grain : COST.sample * (l.wide > 0 ? 2 : 1);
    else {
      const mix = l.noiseMix ?? (l.waveform === 'noise' ? 1 : 0);
      if (mix > 0) c += COST.noise;
      if (mix < 1) c += COST.osc + (l.sub?.level > 0 ? COST.osc : 0) + (l.fm ? COST.fm * (l.fm.op2 ? 2 : 1) : 0) + (l.vibrato?.rate ? COST.moved + COST.osc : 0);
    }
    if (Array.isArray(l.formants)) c += COST.band * l.formants.length;
    else if (l.filter) c += COST.filter * (l.filter.slope === 24 ? 2 : 1);
    if (Array.isArray(l.mods)) c += l.mods.length * (COST.osc + COST.moved);
    if (l.drive > 0) c += COST.shaper;
    if (l.fold) c += COST.shaper;
    if (l.eq) c += COST.filter * 3;
    if (l.comp) c += COST.comp;
    for (const k of ['phaser', 'chorus', 'echo', 'tremolo']) if (l[k]) c += COST[k];
    return c;
  }
  function cueCost(config, opts) {
    if (!config) return 0.2;
    const layers = Array.isArray(config.layers) && config.layers.length ? config.layers : [config];
    // a stand-in only sounds until its recording is there
    const rec = layers.some((l) => l.sample);
    let c = config.retro ? COST.retro : 0;
    for (const l of layers) if (!(rec && l.alt)) c += layerCost(l);
    if (opts?.position != null) c += _hrtfLive < hrtfCap() ? COST.hrtf : COST.panner;
    return c;
  }
  // The loops may have LOOP_SHARE of the budget and the one-shots have the rest and whatever the loops leave, so
  // neither can shut the other out. `k` is what the governor (_checkHealth) lets it have on this machine now.
  const BUDGET = 36, BUDGET_COMPACT = 16, LOOP_SHARE = 0.6;
  const _load = { k: 1, shots: 0, loops: 0, cutAt: 0, strain: 0, checkedAt: 0, under: null, clock: null, badSeconds: 0 };
  let _compact = null;
  function budget() {
    if (_compact === null) _compact = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    return (_compact ? BUDGET_COMPACT : BUDGET) * _load.k;
  }
  const _room = (loop) => (loop ? budget() * LOOP_SHARE : budget() - Math.min(_load.loops, budget() * LOOP_SHARE));

  // How much a voice matters: its priority, less up to 3 for being too quiet to miss (one step for every 12 dB).
  function voiceRank(priority, level = 1) {
    return priority + Math.max(-3, Math.min(0, 20 * Math.log10(Math.max(1e-6, level)) / 12));
  }
  function _drop(i) {
    const v = voices[i];
    if (!v) return null;
    voices[i] = null;
    const k = i >= MAX_SHOTS ? 'loops' : 'shots';
    _load[k] = Math.max(0, _load[k] - v.cost);
    return v;
  }
  // the least of the voices in a range that rank under `rank` (a one-shot takes its equals too, the oldest first)
  function _weakest(loop, rank) {
    let at = -1;
    for (let i = loop ? MAX_SHOTS : 0, to = loop ? MAX_VOICES : MAX_SHOTS; i < to; i++) {
      const v = voices[i];
      if (!v || (loop ? v.rank >= rank - 0.01 : v.rank > rank)) continue;
      if (at === -1 || v.rank < voices[at].rank - 1e-6 || (Math.abs(v.rank - voices[at].rank) <= 1e-6 && v.startedAt < voices[at].startedAt)) at = i;
    }
    return at;
  }

  // A slot for a sound, or -1. `o`: { loop, cost, level (0..1, how loud it is where you are), steal: false (only a
  // free slot will do) }
  function allocateVoice(priority, o = {}) {
    const loop = !!o.loop, cost = Number.isFinite(o.cost) ? o.cost : 0.4, rank = voiceRank(priority, o.level), k = loop ? 'loops' : 'shots';
    _tend();
    let live = 0, free = -1;
    for (let i = 0; i < MAX_VOICES; i++) {
      if (voices[i]) live++;
      else if (free === -1 && (i >= MAX_SHOTS) === loop) free = i;
    }
    // (with none of its kind playing it goes ahead whatever it costs)
    while (free === -1 || (_load[k] > 0 && _load[k] + cost > _room(loop))) {
      const at = o.steal === false ? -1 : _weakest(loop, rank);
      if (at === -1) { vstat.dropped++; return -1; }
      vstat.stolen++;
      _drop(at).stop(true);
      live--;
      free = at;
    }
    vstat.played++;
    if (live + 1 > vstat.peak) vstat.peak = live + 1;
    return free;
  }

  // ⚠ Slots are recycled: a releaser must prove ownership with its token, or a
  // stolen cue's pending end timer frees whoever inherited the slot.
  let _voiceToken = 0;

  function occupyVoice(idx, priority, stopFn, o = {}) {
    const token = ++_voiceToken, cost = Number.isFinite(o.cost) ? o.cost : 0.4;
    voices[idx] = { priority, rank: voiceRank(priority, o.level), cost, startedAt: ctx.currentTime, stop: stopFn, token };
    _load[idx >= MAX_SHOTS ? 'loops' : 'shots'] += cost;
    return token;
  }

  // Omit the token only when the caller can't have been stolen.
  function freeVoice(idx, token) {
    const v = voices[idx];
    if (!v) return;
    if (token != null && v.token !== token) return;   // recycled: not ours to free
    _drop(idx);
    _tend();
  }

  // ── THE GOVERNOR ──
  // Whether the sound card has been left with nothing to play, from the browser's own count where it keeps one
  // (AudioContext.playbackStats), else from the context's clock falling behind. Seconds with a gap in them close
  // together, or one with a big gap, cut the budget by a quarter and shed down to it; it comes back a tenth at a time
  // from 8 seconds after the last cut, and never under half: a full street is 15 units, which half still holds.
  // ⚠ ONLY WHEN THE SOUND IS WHAT'S HEAVY, by the whole budget and not by what's left of it. The street being built
  // drops a buffer now and then with six units of 36 playing, and playing less doesn't help that: cutting for each one
  // took the budget to its floor on every load and kept it there, asleep loops and all (measured in the game, 2026-12-27).
  // ⚠ No timer: it's looked at when sounds start and end and when the listener moves, so a silent page does nothing.
  const HEALTH = { everyS: 1, gapS: 0.008, lagS: 0.03, bigS: 0.1, strain: 1.5, calm: 0.25, light: 0.25, floor: 0.5, cleanS: 8, stepS: 3, learnSeconds: 8 };
  let _tendAt = -1;
  function _tend() {
    if (!ctx || _rendering) return;
    const now = _nowS();
    if (now - _tendAt < 0.25 && now >= _tendAt) return;
    _tendAt = now;
    _checkHealth(now);
    _balanceLoops(now);
  }
  function _checkHealth(now) {
    const H = _load, gap = now - H.checkedAt;
    if (gap < HEALTH.everyS) return;
    H.checkedAt = now;
    const st = ctx.playbackStats, under = st && Number.isFinite(st.underrunDuration) ? st.underrunDuration : null, clock = ctx.currentTime;
    const was = H.under, wasClock = H.clock;
    H.under = under; H.clock = clock;
    // (a page that slept, or a context just started, has nothing to compare with)
    if (gap > 3 || wasClock == null || ctx.state !== 'running' || (typeof document !== 'undefined' && document.hidden)) return;
    const counted = under != null && was != null, lost = counted ? under - was : gap - (clock - wasClock);
    if (lost > (counted ? HEALTH.gapS : HEALTH.lagS)) {
      H.badSeconds++;
      _learnBuffer(H.badSeconds);
      H.strain += lost > HEALTH.bigS ? 2 : 1;
      if (H.strain < HEALTH.strain) return;
      H.strain = 1;   // (the next one cuts again)
      if (H.shots + H.loops > (budget() / H.k) * HEALTH.light) { H.k = Math.max(HEALTH.floor, H.k * 0.75); H.cutAt = now; _shed(); }
      return;
    }
    H.strain = Math.max(0, H.strain - HEALTH.calm);
    if (H.k < 1 && now - H.cutAt > HEALTH.cleanS) { H.k = Math.min(1, H.k + 0.1); H.cutAt = now - HEALTH.cleanS + HEALTH.stepS; }
  }
  // Down to the budget: the least of each kind goes, a loop to sleep and a one-shot for good.
  function _shed() {
    for (const loop of [true, false]) {
      const k = loop ? 'loops' : 'shots';
      while (_load[k] > _room(loop)) {
        const at = _weakest(loop, Infinity);
        if (at === -1) break;
        vstat.shed++;
        _drop(at).stop(true);
      }
    }
  }
  // A machine that keeps running dry starts its next session with a bigger buffer, a step at a time: 20 ms, then
  // 30. It can't be changed on a live context, and everybody else keeps the short one, which is what makes a
  // footstep land with the foot.
  const BUFFER_KEY = 'audioBuffer', BUFFER_STEPS = [0, 0.02, 0.03];
  function _savedBuffer() { try { return Number(global.localStorage?.getItem(BUFFER_KEY)) || 0; } catch { return 0; } }
  let _learned = false;
  function _learnBuffer(badSeconds) {
    if (_learned || badSeconds < HEALTH.learnSeconds) return;
    _learned = true;
    try { const next = BUFFER_STEPS.find((b) => b > _savedBuffer() + 1e-6); if (next) global.localStorage?.setItem(BUFFER_KEY, String(next)); } catch { /* no storage */ }
  }

  // ⚠ A param something slow is patched into is read once a block (2.7 ms), not every sample: a biquad works its
  // coefficients out again for every sample otherwise, and a car's four fans were 12 filters doing it for a
  // doppler that takes a second to move. Never on one an audio-rate source goes into.
  function _slow(param) { try { if (param && 'automationRate' in param) param.automationRate = 'k-rate'; } catch { /* fixed on this node */ } }
  const _fastMods = (mods, held) => !!mods && mods.some((m) => (m?.type === 'lfo' && !(m.rate <= 30)) || (m?.type === 'rand' && !(m.rate <= 200)) || (m?.type === 'env' && !held));

  // THE CUT. Every voice goes through one gain of its own, first after its layers, so a stolen one is gone in
  // CUT_S and costs nothing from then on. It used to be let go of on its own release, up to seconds of it.
  const CUT_S = 0.03;
  function voiceCut(dest, level = 1) {
    const g = ctx.createGain();
    if (level !== 1) g.gain.value = level;
    g.connect(dest);
    return g;
  }
  function cutVoice(g, sound, fade = CUT_S) {
    const t = ctx.currentTime;
    g.gain.cancelScheduledValues(t);
    g.gain.setTargetAtTime(0, t, fade / 4);
    sound?.release?.(t + fade * 2);
    setTimeout(() => { try { g.disconnect(); } catch { /* already gone */ } }, fade * 2000 + 60);
  }

  // layer: { waveform, freq, detune, noiseMix, filter:{type,freq,q,to,time},
  //          adsr:{a,d,s,r}, vibrato:{rate,depth}, tremolo:{rate,depth},
  //          pitchBend:{to,time}, gain,
  //          fm:{ rate|ratio, rateTo|ratioTo, depth|index, depthTo|indexEnd,
  //               wave, time, op2:{ …the same keys again } } }
  // Every travelling parameter uses one {to, time} contract. In fm, the RATIO
  // form is relative to the note and the RATE form is absolute Hz.

  const OSC_WAVES = ['sine', 'square', 'sawtooth', 'triangle'];

  // N bandpasses in PARALLEL on one source, summed (formants; serial filters
  // would narrow to nothing). Shared by ORACLE and `layer.formants`; the handles
  // returned let ORACLE glide its bands.
  function buildResonatorBank(source, dest, bands) {
    const out = [];
    for (const b of bands) {
      const freq = typeof b === 'number' ? b : b.freq;
      if (!(freq > 0)) continue;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = freq;
      // A physically correct Q whistles without breath noise; ORACLE clamps its own.
      bp.Q.value = (typeof b === 'object' && b.q) || 6;
      const g = ctx.createGain();
      g.gain.value = (typeof b === 'object' && b.gain != null) ? b.gain : 1;
      source.connect(bp).connect(g).connect(dest);
      out.push({ filter: bp, gain: g });
    }
    return out;
  }

  // procedural-sfx.js voices as instrument rows. Resolved lazily: that global
  // may load after this file.
  const _codeVoices = new Map();
  function codeVoice(name) {
    if (!name) return null;
    if (_codeVoices.has(name)) return _codeVoices.get(name);
    const cfg = global.ProceduralSFX?.voiceConfig?.(name) || null;
    const row = cfg ? { waveform: cfg.waveform, config: cfg } : null;
    _codeVoices.set(name, row);
    return row;
  }

  // Cached by drive quantised to 0.05 (cue path: no per-note allocation).
  const _driveCurves = new Map();
  function driveCurve(amount) {
    const k = Math.round(Math.max(0, Math.min(1, amount)) * 20) / 20;
    let c = _driveCurves.get(k);
    if (c) return c;
    const n = 2048;
    c = new Float32Array(n);
    // Normalised tanh: monotonic, so it clips rather than folds.
    const g = 1 + k * 24;
    const norm = Math.tanh(g);
    for (let i = 0; i < n; i++) {
      const x = (i / (n - 1)) * 2 - 1;
      c[i] = Math.tanh(x * g) / norm;
    }
    _driveCurves.set(k, c);
    return c;
  }

  // `driveType` clippers, normalised so full scale in is full scale out. `soft`
  // is driveCurve. hard: flat rails · tube: asymmetric tanh (DC blocked in
  // buildLayer) · fuzz: near-square by half drive.
  const DRIVE_TYPES = new Set(['hard', 'tube', 'fuzz']);
  function driveCurveOf(amount, type) {
    if (!DRIVE_TYPES.has(type)) return driveCurve(amount);
    const k = Math.round(Math.max(0, Math.min(1, amount)) * 20) / 20;
    const key = `${type}:${k}`;
    let c = _driveCurves.get(key);
    if (c) return c;
    const n = 2048, g = 1 + k * 24, bias = 0.4 * k;
    const f = type === 'hard' ? (x) => Math.max(-1, Math.min(1, x * g))
      : type === 'tube' ? (x) => Math.tanh(x * g + bias) - Math.tanh(bias)
      : (x) => Math.sign(x) * (1 - Math.exp(-Math.abs(x) * g * 2));
    c = new Float32Array(n);
    let peak = 0;
    for (let i = 0; i < n; i++) { c[i] = f((i / (n - 1)) * 2 - 1); peak = Math.max(peak, Math.abs(c[i])); }
    for (let i = 0; i < n; i++) c[i] /= peak || 1;
    _driveCurves.set(key, c);
    return c;
  }

  // The signal arrives at a quarter level (see `fold` in buildLayer), so the curve
  // folds four times harder: 1 to 6 quarter-turns of a sine.
  function foldCurve(amount) {
    const k = Math.round(Math.max(0, Math.min(1, amount)) * 20) / 20;
    const key = `fold:${k}`;
    let c = _driveCurves.get(key);
    if (c) return c;
    const n = 4096, folds = 1 + k * 5;
    c = new Float32Array(n);
    for (let i = 0; i < n; i++) c[i] = Math.sin(((i / (n - 1)) * 2 - 1) * 4 * folds * Math.PI / 2);
    _driveCurves.set(key, c);
    return c;
  }

  // Filter types whose `gain` (dB) means something.
  const GAIN_FILTERS = new Set(['peaking', 'lowshelf', 'highshelf']);
  // The types a `slope: 24` doubles.
  const SLOPE_FILTERS = new Set(['lowpass', 'highpass', 'bandpass', 'notch']);

  // `layer.mods`: patchable modulation sources. see docs/amp-format.md#mods
  //   { id:'lfo1', type:'lfo', wave:'triangle', rate:3, fade:0.4, to:[{ param:'filter.cutoff', amount:1200 }] }
  // Units: cents for pitch, ratio, cutoff and swept stages; index units for FM;
  // seconds for echo time; 0..1 for the rest.
  // ⚠ A mod->mod patch that closes a loop is dropped: Web Audio mutes a
  // delay-free cycle.
  const MOD_TYPES = new Set(['lfo', 'env', 'rand', 'seq']);
  const MOD_TARGETS = ['pitch', 'fm.index', 'fm.ratio', 'op2.index', 'op2.ratio', 'filter.cutoff', 'filter.q',
    'amp', 'pan', 'echo.time', 'echo.feedback', 'noise.rate',
    'sub.level', 'fold.amount', 'ring.freq', 'eq.freq', 'phaser.rate', 'phaser.freq', 'chorus.rate', 'chorus.depth'];
  // The same sources reach an ORACLE voice (`mods` on a named voice or speak()'s options), on
  // its own targets: pitch and formant in cents (formant moves F1 to F5 together), amp 0..1.
  const VOICE_MOD_TARGETS = ['pitch', 'formant', 'amp'];
  // A doubled stage registers each of its params under one name; a cable reaches all.
  function modTarget(P, name, param, scale = 1) {
    if (P) (P[name] ||= []).push([param, scale]);
  }
  function modTargetSet(mods) {
    const s = new Set();
    for (const m of mods) for (const c of (Array.isArray(m?.to) ? m.to : [])) if (c?.param) s.add(c.param);
    return s;
  }
  // Authored order, so the first patch wins a would-be loop.
  function modPatches(mods) {
    const byId = new Map();
    for (const m of mods) if (m && MOD_TYPES.has(m.type) && m.id && !byId.has(m.id)) byId.set(m.id, m);
    const edges = new Map([...byId.keys()].map(k => [k, new Set()]));
    const reaches = (from, to) => {
      const seen = new Set(), q = [from];
      while (q.length) { const k = q.pop(); if (k === to) return true; if (seen.has(k)) continue; seen.add(k); q.push(...(edges.get(k) || [])); }
      return false;
    };
    const patches = [];
    for (const m of byId.values()) {
      for (const c of (Array.isArray(m.to) ? m.to : [])) {
        if (!c || typeof c.param !== 'string' || !Number.isFinite(c.amount) || c.amount === 0) continue;
        const mm = /^mod\.(.+)\.(rate|amount)$/.exec(c.param);
        if (mm) {
          if (!byId.has(mm[1]) || reaches(mm[1], m.id)) continue;   // unknown, self or a loop
          edges.get(m.id).add(mm[1]);
        }
        patches.push({ mod: m, param: c.param, amount: c.amount });
      }
    }
    return { byId, patches };
  }
  // Seeded, so a rendered cue is the same cue every time.
  function modRandom(seed) {
    let a = (Number.isFinite(seed) ? seed : 1) >>> 0 || 1;
    return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  // P maps a target name to a list of [AudioParam, scale]; each cable's gain is amount * scale.
  // `span` is how long the note can last, for the random and sequenced steps. Returns release hooks.
  function buildMods(mods, P, time, span, nodes, layer, held = false, ac = ctx) {
    const { byId, patches } = modPatches(mods);
    const out = new Map();      // id -> the source's depth gain, which every cable leaves from
    const releases = [];
    for (const m of byId.values()) {
      let src = null;
      if (m.type === 'lfo') {
        src = ac.createOscillator();
        src.type = OSC_WAVES.includes(m.wave) ? m.wave : 'sine';
        src.frequency.setValueAtTime(Math.max(0, Number.isFinite(m.rate) ? m.rate : 2), time);
        modTarget(P, `mod.${m.id}.rate`, src.frequency, 1);
      } else if (ac.createConstantSource) {
        src = ac.createConstantSource();
        const o = src.offset;
        if (m.type === 'env') {
          const a = Math.max(0.001, m.a ?? 0.01), d = Math.max(0.001, m.d ?? 0.2), s = Math.max(0, Math.min(1, m.s ?? 0));
          o.setValueAtTime(0, time);
          o.linearRampToValueAtTime(1, time + a);
          if (m.curve === 'exp') o.setTargetAtTime(s, time + a, d / 3);
          else o.linearRampToValueAtTime(s, time + a + d);
          const r = Math.max(0.005, m.r ?? 0.2);
          releases.push((t) => { o.cancelScheduledValues(t); o.setTargetAtTime(0, t, r / 3); });
        } else if (m.type === 'seq' || m.type === 'rand') {
          // Steps are scheduled `span` seconds ahead. A held cue (an ambient bed: no hold
          // given) runs as long as it's wanted, so it schedules the next stretch while the one
          // before is still playing, until it's released. Before this a bed's random and
          // sequenced mods froze 30 s in.
          const seq = m.type === 'seq';
          const steps = seq ? (Array.isArray(m.steps) && m.steps.length ? m.steps.slice(0, 64) : [0])
            .map(v => Math.max(-1, Math.min(1, Number(v) || 0))) : null;
          const rate = Math.max(0.05, Math.min(200, Number.isFinite(m.rate) ? m.rate : (seq ? 8 : 4)));
          const rnd = seq ? null : modRandom(m.seed);
          // `density` (rand only): each step is +1 with that chance and -1 otherwise, so an `amp`
          // cable gates the layer into sparse bursts: crackle, static, a Geiger counter.
          const dens = !seq && Number.isFinite(m.density) ? Math.max(0, Math.min(1, m.density)) : null;
          const next = (i) => (seq ? steps[i % steps.length] : dens != null ? (rnd() < dens ? 1 : -1) : rnd() * 2 - 1);
          const glide = seq ? m.glide : (m.smooth && dens == null);
          let i = 0;
          const schedule = (until) => {
            const end = Math.min(i + 4000, Math.ceil((until - time) * rate) + 1);
            for (; i < end; i++) {
              const v = next(i), t = time + i / rate;
              if (i === 0) o.setValueAtTime(v, t);
              else if (glide) o.linearRampToValueAtTime(v, t); else o.setValueAtTime(v, t);
            }
          };
          schedule(time + span);
          // (never offline: a render is as long as it is, and a timer would hold Node open)
          if (held && !_rendering && typeof setInterval === 'function') {
            const c = ac;
            const timer = setInterval(() => schedule(c.currentTime + span), (span / 3) * 1000);
            timer.unref?.();
            const stop = () => clearInterval(timer);
            releases.push(stop);
            src.addEventListener?.('ended', stop);   // stopped without a release (a stolen voice)
          }
        }
      }
      if (!src) continue;   // no ConstantSource on this browser: the env and rand mods sit out
      const depth = ac.createGain();
      if (m.fade > 0) { depth.gain.setValueAtTime(0, time); depth.gain.linearRampToValueAtTime(1, time + m.fade); }
      else depth.gain.value = 1;
      src.connect(depth);
      src.start(time);
      nodes.push(src);
      out.set(m.id, depth);
      modTarget(P, `mod.${m.id}.amount`, depth.gain, 1);
      if (_probe) _probe('mod', m.id, depth, layer);
    }
    for (const p of patches) {
      const from = out.get(p.mod.id), targets = P[p.param];
      if (!from || !targets) continue;          // the layer has no such stage
      for (const [param, scale] of targets) {
        const cable = ac.createGain();
        cable.gain.value = p.amount * scale;
        from.connect(cable).connect(param);
      }
    }
    return releases;
  }

  // `layer.modes`: modal synthesis of a struck object.
  //   modes: { hardness: 0..1, strike: 0..1, partials: [{ freq, decay, gain }] }
  // `decay` is seconds to -60 dB. Only gain, delay and pan apply; adsr.r is the
  // steal release. Each mode is a sine, not a high-Q bandpass (browsers disagree
  // on biquads that sharp). see docs/systems-procedural-audio.md#struck-surfaces-modes
  const MAX_MODES = 8;
  function buildModes(layer, destination, time) {
    const m = layer.modes;
    const nodes = [];
    const hard = Math.max(0, Math.min(1, m.hardness ?? 0.7));
    // contact time (s): 2.6 ms soft mallet down to 0.1 ms steel on glass
    const contact = 0.0025 * (1 - hard) * (1 - hard) + 0.0001;
    const nyq = ctx.sampleRate * 0.45;
    const out = ctx.createGain();
    out.gain.value = layer.gain ?? 1;
    out.connect(destination);
    let ring = 0;
    const partials = (Array.isArray(m.partials) ? m.partials : [])
      .filter(p => p && p.freq > 20 && p.freq < nyq && p.decay > 0 && p.gain > 0)
      .slice(0, MAX_MODES);
    for (const p of partials) {
      // Half-sine contact pulse spectrum at this frequency (first null at 1.5 / contact).
      const x = 2 * p.freq * contact;
      const pass = Math.abs(x - 1) < 1e-3 ? Math.PI / 4 : Math.abs(Math.cos(Math.PI * x / 2) / (1 - x * x));
      const level = p.gain * Math.max(0.02, pass);
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(p.freq, time);
      if (_dopSink) { _slow(osc.detune); _dopSink.push(osc.detune); }
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, time);
      g.gain.linearRampToValueAtTime(level, time + contact);
      g.gain.setTargetAtTime(0, time + contact, p.decay / 6.91);
      osc.connect(g).connect(out);
      const end = time + contact + p.decay;
      osc.start(time);
      osc.stop(end + 0.02);
      nodes.push([osc, end + 0.02]);
      if (end > ring) ring = end;
    }
    if (m.strike > 0) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer();
      src.loop = true;   // a random offset can land near the buffer's end
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.min(nyq, 1200 + 9000 * hard);
      lp.Q.value = 0.7;
      const g = ctx.createGain();
      const len = contact * 3 + 0.002;
      g.gain.setValueAtTime(m.strike, time);
      g.gain.setTargetAtTime(0, time, len / 3);
      src.connect(lp).connect(g).connect(out);
      src.start(time, noiseOffset(layer));
      src.stop(time + len * 3 + 0.01);
      nodes.push([src, time + len * 3 + 0.01]);
      if (time + len * 3 > ring) ring = time + len * 3;
    }
    const r = Math.max(0.01, layer.adsr?.r ?? 0.05);
    let released = false;
    function release(atTime) {
      if (released) return;
      released = true;
      const t = Math.max(atTime, ctx.currentTime);
      if (t >= ring) return;   // already rung out
      out.gain.cancelScheduledValues(t);
      out.gain.setValueAtTime(layer.gain ?? 1, t);
      out.gain.linearRampToValueAtTime(0, t + r);
      // only sooner: a later stop() would undo the one each node already has
      for (const [n, end] of nodes) if (end > t + r + 0.02) n.stop(t + r + 0.02);
    }
    return { release, gainNode: out };
  }

  function buildLayer(layer, destination, time, holdSeconds) {
    const nodes = [];
    if (layer.delay) time = time + layer.delay;
    // `mute` builds nothing; the gain node is for setLoopGain.
    if (layer.mute) return { release() {}, gainNode: ctx.createGain() };
    if (layer.modes && !layer.waveform) {
      // a struck object rings for its own decays; holdSeconds doesn't hold it
      if (Number.isFinite(layer.pan) && layer.pan !== 0 && ctx.createStereoPanner) {
        const p = ctx.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, layer.pan));
        p.connect(destination);
        destination = p;
      }
      return buildModes(layer, destination, time);
    }
    const mods = Array.isArray(layer.mods) && layer.mods.length ? layer.mods : null;
    const P = mods ? Object.create(null) : null;   // mod targets, filled as each stage is built
    const wants = mods ? modTargetSet(mods) : null;
    // Per-layer pan, last in the chain so the echo comes from the same side.
    if (((Number.isFinite(layer.pan) && layer.pan !== 0) || wants?.has('pan')) && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, layer.pan || 0));
      p.connect(destination);
      destination = p;
      modTarget(P, 'pan', p.pan, 1);
    }
    const adsr = layer.adsr || { a: 0.01, d: 0.05, s: 0.7, r: 0.15 };
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, time);
    let tone = null, sub = null;
    const slowParams = [];   // detunes only something slow is patched into (_slow)
    const noiseMix = layer.noiseMix ?? (layer.waveform === 'noise' ? 1 : 0);

    if (noiseMix < 1) {
      tone = ctx.createOscillator();
      tone.type = OSC_WAVES.includes(layer.waveform) ? layer.waveform : 'square';
      const freq = layer.freq || 440;
      tone.frequency.setValueAtTime(freq, time);
      if (layer.detune) tone.detune.setValueAtTime(layer.detune, time);
      modTarget(P, 'pitch', tone.detune, 1);
      if (!(layer.vibrato?.rate > 30)) slowParams.push(tone.detune);
      if (_dopSink) _dopSink.push(tone.detune);
      if (layer.pitchBend?.to) {
        tone.frequency.setTargetAtTime(layer.pitchBend.to, time, Math.max(0.01, (layer.pitchBend.time || 0.2) / 3));
      }
      // Sub one or two octaves down: follows every pitch mover except FM.
      if (layer.sub?.level > 0) {
        const div = Math.pow(2, layer.sub.octave === 2 ? 2 : 1);
        sub = ctx.createOscillator();
        sub.type = OSC_WAVES.includes(layer.sub.wave) ? layer.sub.wave : 'sine';
        sub.frequency.setValueAtTime(freq / div, time);
        if (layer.detune) sub.detune.setValueAtTime(layer.detune, time);
        if (layer.pitchBend?.to) {
          sub.frequency.setTargetAtTime(layer.pitchBend.to / div, time, Math.max(0.01, (layer.pitchBend.time || 0.2) / 3));
        }
        modTarget(P, 'pitch', sub.detune, 1);
        if (!(layer.vibrato?.rate > 30)) slowParams.push(sub.detune);
        if (_dopSink) _dopSink.push(sub.detune);
      }
      if (layer.vibrato?.rate) {
        const lfo = ctx.createOscillator();
        lfo.frequency.value = layer.vibrato.rate;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = layer.vibrato.depth || 10;
        lfo.connect(lfoGain).connect(tone.detune);
        if (sub) lfoGain.connect(sub.detune);
        lfo.start(time);
        nodes.push(lfo);
      }
      // Audio-rate FM into tone.frequency; `depth` is deviation in Hz.
      // `rate` is absolute Hz (impacts); `ratio` scales with the note (instruments).
      // ⚠ `index` = deviation / MODULATOR freq. note() in procedural-sfx.js
      // divides by the carrier instead. see docs/amp-format.md#fm-modulation
      const fmc = layer.fm;
      if (fmc && (fmc.rate || fmc.ratio)) {
        const carrier = layer.freq || 440;
        const tc = Math.max(0.005, (fmc.time || 0.2) / 3);
        const modRate = fmc.ratio ? carrier * fmc.ratio : fmc.rate;
        const mod = ctx.createOscillator();
        mod.type = OSC_WAVES.includes(fmc.wave) ? fmc.wave : 'sine';
        mod.frequency.setValueAtTime(modRate, time);
        // A ratio voice follows its carrier through a pitch bend unless ratioTo/rateTo is set.
        const modRateTo = fmc.ratioTo != null ? carrier * fmc.ratioTo
          : fmc.rateTo != null ? fmc.rateTo
          : (fmc.ratio && layer.pitchBend?.to) ? layer.pitchBend.to * fmc.ratio
          : null;
        if (modRateTo) mod.frequency.setTargetAtTime(modRateTo, time, tc);
        const modGain = ctx.createGain();
        // Velocity scales the ATTACK index by `bright`, centred on 0.5; the sweep
        // target isn't scaled. see docs/amp-format.md#velocity-and-timbre
        const vel = layer.velocity;
        const bright = (vel != null && fmc.bright) ? Math.max(0, 1 + (vel - 0.5) * fmc.bright) : 1;
        modGain.gain.setValueAtTime((fmc.index != null ? fmc.index * modRate : (fmc.depth ?? 100)) * bright, time);
        const depthTo = fmc.indexEnd != null ? fmc.indexEnd * (modRateTo || modRate) : fmc.depthTo;
        if (depthTo != null) modGain.gain.setTargetAtTime(depthTo, time, tc);
        // Operator 2 in SERIES (modulates the modulator). Its ratio is against the
        // NOTE, not the operator below. see docs/amp-format.md#a-second-operator
        const op2 = fmc.op2;
        if (op2 && (op2.rate || op2.ratio)) {
          const r2 = op2.ratio ? carrier * op2.ratio : op2.rate;
          const tc2 = Math.max(0.005, (op2.time ?? fmc.time ?? 0.2) / 3);
          const m2 = ctx.createOscillator();
          m2.type = OSC_WAVES.includes(op2.wave) ? op2.wave : 'sine';
          m2.frequency.setValueAtTime(r2, time);
          const r2To = op2.ratioTo != null ? carrier * op2.ratioTo : op2.rateTo;
          if (r2To) m2.frequency.setTargetAtTime(r2To, time, tc2);
          const g2 = ctx.createGain();
          g2.gain.setValueAtTime(op2.index != null ? op2.index * r2 : (op2.depth ?? 100), time);
          const d2To = op2.indexEnd != null ? op2.indexEnd * (r2To || r2) : op2.depthTo;
          if (d2To != null) g2.gain.setTargetAtTime(d2To, time, tc2);
          m2.connect(g2).connect(mod.frequency);
          modTarget(P, 'op2.index', g2.gain, r2);
          modTarget(P, 'op2.ratio', m2.detune, 1);
          slowParams.push(m2.detune);
          if (_dopSink) _dopSink.push(m2.detune);
          m2.start(time);
          nodes.push(m2);
        }
        mod.connect(modGain).connect(tone.frequency);
        modTarget(P, 'fm.index', modGain.gain, modRate);
        modTarget(P, 'fm.ratio', mod.detune, 1);
        // Doppler moves the modulators with the carrier, so a ratio stays a ratio.
        slowParams.push(mod.detune);
        if (_dopSink) _dopSink.push(mod.detune);
        mod.start(time);
        nodes.push(mod);
      }
    }

    let noiseSrc = null;
    if (noiseMix > 0) {
      noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = noiseBuffer(layer.noise);
      noiseSrc.loop = true;
      // `noiseRate` < 1 is darker
      if (layer.noiseRate > 0) noiseSrc.playbackRate.value = layer.noiseRate;
      modTarget(P, 'noise.rate', noiseSrc.playbackRate, 1);
      if (_dopSink && noiseSrc.detune) _dopSink.push(noiseSrc.detune);
    }

    let mixPoint = gain;

    // Drive 0..1, after the envelope and before the filter (an amplifier, not an
    // effect). Normalised, so drive adds harmonics without level.
    if (layer.drive > 0) {
      const shaper = ctx.createWaveShaper();
      shaper.curve = driveCurveOf(layer.drive, layer.driveType);
      shaper.oversample = '4x';   // the clipper makes harmonics above Nyquist; fold them back
      mixPoint.connect(shaper);
      mixPoint = shaper;
      // block the tube curve's DC offset
      if (layer.driveType === 'tube') {
        const dcBlock = ctx.createBiquadFilter();
        dcBlock.type = 'highpass';
        dcBlock.frequency.value = 12;
        dcBlock.Q.value = -3.01;   // dB for a highpass: Butterworth, no bump
        mixPoint.connect(dcBlock);
        mixPoint = dcBlock;
      }
    }

    // Wavefolder. The quarter-level input leaves headroom for a `fold.amount`
    // cable (depth 1 doubles the folds).
    if (layer.fold) {
      const pre = ctx.createGain();
      pre.gain.value = 0.25;
      const shaper = ctx.createWaveShaper();
      shaper.curve = foldCurve(layer.fold.amount ?? 0.5);
      shaper.oversample = '4x';
      mixPoint.connect(pre).connect(shaper);
      mixPoint = shaper;
      modTarget(P, 'fold.amount', pre.gain, 0.25);
    }

    // Ring mod: `ratio` follows the note, `freq` is fixed Hz. A gain of 0 with
    // the oscillator wired into its gain multiplies the two.
    const rc = layer.ring;
    if (rc && (rc.ratio > 0 || rc.freq > 0)) {
      const carrier = layer.freq || 440;
      const ro = ctx.createOscillator();
      ro.type = OSC_WAVES.includes(rc.wave) ? rc.wave : 'sine';
      ro.frequency.setValueAtTime(rc.ratio > 0 ? carrier * rc.ratio : rc.freq, time);
      if (rc.ratio > 0 && layer.pitchBend?.to) {
        ro.frequency.setTargetAtTime(layer.pitchBend.to * rc.ratio, time, Math.max(0.01, (layer.pitchBend.time || 0.2) / 3));
      }
      const product = ctx.createGain();
      product.gain.value = 0;
      ro.connect(product.gain);
      const mix = Math.max(0, Math.min(1, rc.mix ?? 1));
      const sum = ctx.createGain();
      const wet = ctx.createGain();
      wet.gain.value = mix;
      mixPoint.connect(product).connect(wet).connect(sum);
      if (mix < 1) {
        const dry = ctx.createGain();
        dry.gain.value = 1 - mix;
        mixPoint.connect(dry).connect(sum);
      }
      mixPoint = sum;
      modTarget(P, 'ring.freq', ro.detune, 1);
      slowParams.push(ro.detune);
      if (_dopSink) _dopSink.push(ro.detune);
      ro.start(time);
      nodes.push(ro);
    }

    // Formants: a resonator bank that overrides `filter`. Bare Hz or {freq, q, gain};
    // `[700, 1220, 2600]` is roughly /ɑ/.
    if (Array.isArray(layer.formants) && layer.formants.length) {
      const sum = ctx.createGain();
      buildResonatorBank(mixPoint, sum, layer.formants);
      mixPoint = sum;
    } else if (layer.filter) {
      const filter = ctx.createBiquadFilter();
      filter.type = layer.filter.type || 'lowpass';
      filter.Q.value = layer.filter.q ?? 1;
      filter.frequency.setValueAtTime(layer.filter.freq || 4000, time);
      if (GAIN_FILTERS.has(filter.type) && Number.isFinite(layer.filter.gain)) {
        filter.gain.setValueAtTime(layer.filter.gain, time);
      }
      // Sweep: the same {to, time} contract as pitchBend.
      if (layer.filter.to) {
        filter.frequency.setTargetAtTime(
          layer.filter.to, time, Math.max(0.01, (layer.filter.time || 0.2) / 3)
        );
      }
      // ⚠ mixPoint, not `gain`, or the filter routes around the drive stage.
      mixPoint.connect(filter);
      mixPoint = filter;
      // cutoff moves on detune (cents): the same interval at any cutoff
      modTarget(P, 'filter.cutoff', filter.detune, 1);
      modTarget(P, 'filter.q', filter.Q, 1);
      slowParams.push(filter.detune);
      if (_dopSink) _dopSink.push(filter.detune);
      // `slope: 24`: a second flat stage; the resonance stays the first stage's.
      if (layer.filter.slope === 24 && SLOPE_FILTERS.has(filter.type)) {
        const f2 = ctx.createBiquadFilter();
        f2.type = filter.type;
        // Q is dB for the passes (-3.01 is Butterworth)
        f2.Q.value = filter.type === 'lowpass' || filter.type === 'highpass' ? -3.01 : filter.Q.value;
        f2.frequency.setValueAtTime(layer.filter.freq || 4000, time);
        if (layer.filter.to) {
          f2.frequency.setTargetAtTime(layer.filter.to, time, Math.max(0.01, (layer.filter.time || 0.2) / 3));
        }
        mixPoint.connect(f2);
        mixPoint = f2;
        modTarget(P, 'filter.cutoff', f2.detune, 1);
        slowParams.push(f2.detune);
        if (_dopSink) _dopSink.push(f2.detune);
      }
    }

    // EQ: low shelf, peak, high shelf (dB). `eq.freq` sweeps the peak, in cents.
    if (layer.eq) {
      const e = layer.eq;
      const band = (type, freq, dB, q) => {
        const b = ctx.createBiquadFilter();
        b.type = type;
        b.frequency.value = freq;
        b.gain.value = Math.max(-24, Math.min(24, Number(dB) || 0));
        if (q != null) b.Q.value = q;
        mixPoint.connect(b);
        mixPoint = b;
        return b;
      };
      band('lowshelf', e.lowFreq || 200, e.low);
      const mid = band('peaking', e.midFreq || 1000, e.mid, Math.max(0.1, e.q ?? 0.9));
      band('highshelf', e.highFreq || 4000, e.high);
      modTarget(P, 'eq.freq', mid.detune, 1);
    }

    // Per-layer compressor plus make-up gain; the probe lets the Rack show reduction.
    if (layer.comp) {
      const c = layer.comp;
      const dc = ctx.createDynamicsCompressor();
      const clamp = (v, lo, hi, d) => Math.max(lo, Math.min(hi, Number.isFinite(v) ? v : d));
      dc.threshold.value = clamp(c.threshold, -100, 0, -24);
      dc.ratio.value = clamp(c.ratio, 1, 20, 4);
      dc.knee.value = clamp(c.knee, 0, 40, 6);
      dc.attack.value = clamp(c.attack, 0, 1, 0.005);
      dc.release.value = clamp(c.release, 0, 1, 0.15);
      const makeup = ctx.createGain();
      makeup.gain.value = Math.pow(10, clamp(c.makeup, -24, 24, 0) / 20);
      mixPoint.connect(dc).connect(makeup);
      mixPoint = makeup;
      if (_probe) _probe('comp', 'comp', dc, layer);
    }

    if (layer.tremolo?.rate) {
      const tGain = ctx.createGain();
      mixPoint.connect(tGain);
      const lfo = ctx.createOscillator();
      lfo.frequency.value = layer.tremolo.rate;
      const lfoGain = ctx.createGain();
      lfoGain.gain.value = layer.tremolo.depth ?? 0.3;
      lfo.connect(lfoGain);
      tGain.gain.value = 1;
      lfoGain.connect(tGain.gain);
      lfo.start(time);
      nodes.push(lfo);
      mixPoint = tGain;
    }

    // Built only for an `amp` patch: depth 1 swings between silence and double.
    if (wants?.has('amp')) {
      const aGain = ctx.createGain();
      aGain.gain.value = 1;
      mixPoint.connect(aGain);
      mixPoint = aGain;
      modTarget(P, 'amp', aGain.gain, 1);
    }

    // Phaser: swept allpasses mixed with dry. `depth` 1 sweeps two octaves either
    // side of `freq`; `mix` 0.5 is the deepest notch.
    if (layer.phaser) {
      const ph = layer.phaser;
      const n = [2, 4, 6, 8, 12].includes(ph.stages) ? ph.stages : 4;
      const mix = Math.max(0, Math.min(1, ph.mix ?? 0.5));
      const lfo = ctx.createOscillator();
      lfo.frequency.setValueAtTime(Math.max(0, Number.isFinite(ph.rate) ? ph.rate : 0.5), time);
      const sweep = ctx.createGain();
      sweep.gain.value = Math.max(0, Math.min(1, ph.depth ?? 0.7)) * 2400;
      lfo.connect(sweep);
      let x = mixPoint;
      for (let i = 0; i < n; i++) {
        const ap = ctx.createBiquadFilter();
        ap.type = 'allpass';
        ap.frequency.value = Math.max(20, ph.freq || 800);
        ap.Q.value = 0.6;
        sweep.connect(ap.detune);
        x.connect(ap);
        x = ap;
        modTarget(P, 'phaser.freq', ap.detune, 1);
      }
      const sum = ctx.createGain();
      const wet = ctx.createGain(); wet.gain.value = mix;
      const dry = ctx.createGain(); dry.gain.value = 1 - mix;
      x.connect(wet).connect(sum);
      mixPoint.connect(dry).connect(sum);
      mixPoint = sum;
      modTarget(P, 'phaser.rate', lfo.frequency, 1);
      lfo.start(time);
      nodes.push(lfo);
    }

    // Chorus: two wandering delays in antiphase, one per ear (the layer is stereo
    // from here). Under 5 ms with `feedback` is a flanger. `depth` is a fraction
    // of the delay, so it never reaches zero.
    if (layer.chorus) {
      const cc = layer.chorus;
      const base = Math.max(0.0005, Math.min(0.05, cc.delay ?? 0.015));
      const mix = Math.max(0, Math.min(1, cc.mix ?? 0.5));
      const fbv = Math.max(0, Math.min(0.9, cc.feedback ?? 0));
      const lfo = ctx.createOscillator();
      lfo.frequency.setValueAtTime(Math.max(0, Number.isFinite(cc.rate) ? cc.rate : 0.8), time);
      const swing = ctx.createGain();
      swing.gain.value = Math.max(0, Math.min(1, cc.depth ?? 0.3)) * base;
      lfo.connect(swing);
      const flip = ctx.createGain();
      flip.gain.value = -1;
      swing.connect(flip);
      const merge = ctx.createChannelMerger(2);
      const dry = ctx.createGain();
      dry.gain.value = 1 - mix;
      mixPoint.connect(dry);
      dry.connect(merge, 0, 0);
      dry.connect(merge, 0, 1);
      for (const [side, mod] of [[0, swing], [1, flip]]) {
        const d = ctx.createDelay(0.1);
        d.delayTime.value = base;
        mod.connect(d.delayTime);
        const wet = ctx.createGain();
        wet.gain.value = mix;
        mixPoint.connect(d);
        if (fbv > 0) { const fb = ctx.createGain(); fb.gain.value = fbv; d.connect(fb).connect(d); }
        d.connect(wet).connect(merge, 0, side);
      }
      mixPoint = merge;
      modTarget(P, 'chorus.rate', lfo.frequency, 1);
      modTarget(P, 'chorus.depth', swing.gain, base);
      lfo.start(time);
      nodes.push(lfo);
    }

    // Echo: delay + feedback loop. mix 0–1; delay in seconds; feedback 0–1.
    if (layer.echo?.mix > 0) {
      const mix = layer.echo.mix;
      const delayNode = ctx.createDelay(2.0);
      delayNode.delayTime.value = layer.echo.delay ?? 0.18;
      const fb = ctx.createGain(); fb.gain.value = layer.echo.feedback ?? 0.35;
      const dry = ctx.createGain(); dry.gain.value = 1 - mix;
      const wet = ctx.createGain(); wet.gain.value = mix;
      mixPoint.connect(dry).connect(destination);
      mixPoint.connect(wet).connect(delayNode);
      delayNode.connect(fb).connect(delayNode);
      delayNode.connect(destination);
      modTarget(P, 'echo.time', delayNode.delayTime, 1);
      // depth 1 is all the room left under 0.95 (past 1 runs away)
      modTarget(P, 'echo.feedback', fb.gain, Math.max(0, 0.95 - fb.gain.value));
      // `heads: 2`: a second head at half the delay (tape gallop)
      if (layer.echo.heads === 2) {
        const head2 = ctx.createDelay(1.0);
        head2.delayTime.value = (layer.echo.delay ?? 0.18) / 2;
        const h2 = ctx.createGain();
        h2.gain.value = 0.7;
        delayNode.connect(head2).connect(h2).connect(destination);
        modTarget(P, 'echo.time', head2.delayTime, 0.5);
      }
    } else {
      mixPoint.connect(destination);
    }

    if (tone) {
      const toneGain = noiseMix > 0 ? ctx.createGain() : null;
      if (toneGain) { toneGain.gain.value = 1 - noiseMix; tone.connect(toneGain).connect(gain); }
      else tone.connect(gain);
      tone.start(time);
      nodes.push(tone);
      if (sub) {
        const subGain = ctx.createGain();
        subGain.gain.value = Math.min(1, layer.sub.level);
        sub.connect(subGain).connect(toneGain || gain);
        modTarget(P, 'sub.level', subGain.gain, 1);
        sub.start(time);
        nodes.push(sub);
      }
    }
    if (noiseSrc) {
      const noiseGain = ctx.createGain();
      noiseGain.gain.value = noiseMix;
      // Left channel alone is mono; `width` blends the right ear to the other
      // channel, equal-power.
      const split = ctx.createChannelSplitter(2);
      noiseSrc.connect(split);
      const width = Math.max(0, Math.min(1, layer.width || 0));
      if (width > 0) {
        const merge = ctx.createChannelMerger(2);
        const same = ctx.createGain(), other = ctx.createGain();
        same.gain.value = Math.cos(width * Math.PI / 2);
        other.gain.value = Math.sin(width * Math.PI / 2);
        split.connect(merge, 0, 0);
        split.connect(same, 0).connect(merge, 0, 1);
        split.connect(other, 1).connect(merge, 0, 1);
        merge.connect(noiseGain);
      } else {
        split.connect(noiseGain, 0);
      }
      noiseGain.connect(gain);
      noiseSrc.start(time, noiseOffset(layer));
      nodes.push(noiseSrc);
    }

    if (!_fastMods(mods, holdSeconds == null)) for (const p of slowParams) _slow(p);
    // Mods go last, after every stage registered. 30 s is playSfx's hold cap.
    const span = holdSeconds != null
      ? (layer.adsr?.a ?? 0.01) + (layer.adsr?.d ?? 0.05) + holdSeconds + (layer.adsr?.r ?? 0.15)
      : 30;
    const modReleases = mods ? buildMods(mods, P, time, span, nodes, layer, holdSeconds == null) : null;

    // `curve: 'exp'`: exponential decay/release with τ = d/3; same timing as linear.
    const peak = layer.gain ?? 1;
    const sustainLevel = peak * (adsr.s ?? 0.7);
    const expo = adsr.curve === 'exp';
    const tau = Math.max(0.001, (adsr.d ?? 0.05) / 3);
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak, time + (adsr.a ?? 0.01));
    if (expo) gain.gain.setTargetAtTime(sustainLevel, time + (adsr.a ?? 0.01), tau);
    else gain.gain.linearRampToValueAtTime(sustainLevel, time + (adsr.a ?? 0.01) + (adsr.d ?? 0.05));

    const releaseTime = adsr.r ?? 0.15;
    const attackEnd = time + (adsr.a ?? 0.01);
    const decayEnd = attackEnd + (adsr.d ?? 0.05);

    // ⚠ The envelope at `t`, computed from the schedule. Never read `.value`:
    // releases are scheduled at build time, when it's still the default 1, which
    // pins full gain back on a decayed note (a phantom second note).
    function envelopeAt(t) {
      if (t <= time) return 0;
      if (t < attackEnd) return peak * ((t - time) / Math.max(1e-6, attackEnd - time));
      if (expo) return sustainLevel + (peak - sustainLevel) * Math.exp(-(t - attackEnd) / tau);
      if (t < decayEnd) {
        const k = (t - attackEnd) / Math.max(1e-6, decayEnd - attackEnd);
        return peak + (sustainLevel - peak) * k;
      }
      return sustainLevel;
    }

    let released = false;
    function release(atTime) {
      if (released) return;
      released = true;
      const t = Math.max(atTime, ctx.currentTime);
      gain.gain.cancelScheduledValues(t);
      if (expo) {
        // exponential to -80 dB, then zero, so it ends
        const v0 = Math.max(1e-5, envelopeAt(t));
        gain.gain.setValueAtTime(v0, t);
        gain.gain.exponentialRampToValueAtTime(Math.min(v0, v0 * 1e-4 + 1e-6), t + releaseTime);
        gain.gain.setValueAtTime(0, t + releaseTime);
      } else {
        gain.gain.setValueAtTime(envelopeAt(t), t);
        gain.gain.linearRampToValueAtTime(0, t + releaseTime);
      }
      if (modReleases) for (const r of modReleases) r(t);
      for (const n of nodes) {
        try { n.stop(t + releaseTime + 0.02); } catch { /* lfo already stopped */ }
      }
    }

    if (holdSeconds != null) {
      release(time + (adsr.a ?? 0.01) + (adsr.d ?? 0.05) + holdSeconds);
    }

    return { release, gainNode: gain };
  }

  // Per-play variation (`config.vary`), so a cue that fires again and again isn't the same
  // samples every time: `{ pitch, time, filter, gain }`, each the most it may move either way,
  // in cents, a fraction of its timing, cents, and dB. Pitch moves every frequency a layer has
  // (the note, a bend's target, an absolute-rate modulator, a ring oscillator, a struck object's
  // partials, the sub through the note); a ratio follows the note by itself. Filter moves the
  // biquad and the formants. Time scales the envelope, the layer delays and the hold, so a
  // lower, slower hit is one draw rather than two that disagree. Returns a new config and the
  // gain factor; without `vary` it returns the config untouched. see docs/amp-format.md#vary
  function varyConfig(config, rnd = Math.random) {
    const v = config && config.vary;
    if (!v) return { config, gain: 1 };
    const span = (x) => (Number(x) > 0 ? (rnd() * 2 - 1) * Number(x) : 0);
    const p = Math.pow(2, span(v.pitch) / 1200), f = Math.pow(2, span(v.filter) / 1200);
    const t = 1 + Math.max(-0.5, Math.min(0.5, span(v.time)));
    const gain = Math.pow(10, span(v.gain) / 20);
    const hz = (x) => (Number.isFinite(x) ? x * p : x);
    const op = (o) => (o ? { ...o, ...(o.rate ? { rate: hz(o.rate) } : {}), ...(o.rateTo ? { rateTo: hz(o.rateTo) } : {}), ...(o.op2 ? { op2: op(o.op2) } : {}) } : o);
    const one = (l) => {
      const o = { ...l };
      if (o.freq) o.freq = hz(o.freq);
      if (o.pitchBend?.to) o.pitchBend = { ...o.pitchBend, to: hz(o.pitchBend.to), time: (o.pitchBend.time ?? 0.2) * t };
      if (o.fm) o.fm = op(o.fm);
      if (o.ring?.freq) o.ring = { ...o.ring, freq: hz(o.ring.freq) };
      if (o.modes?.partials) o.modes = { ...o.modes, partials: o.modes.partials.map((q) => ({ ...q, freq: hz(q.freq), decay: q.decay * t })) };
      if (o.filter?.freq) o.filter = { ...o.filter, freq: o.filter.freq * f };
      if (Array.isArray(o.formants)) o.formants = o.formants.map((q) => (typeof q === 'number' ? q * f : { ...q, freq: q.freq * f }));
      if (o.adsr) o.adsr = { ...o.adsr, a: (o.adsr.a ?? 0.01) * t, d: (o.adsr.d ?? 0.05) * t, r: (o.adsr.r ?? 0.15) * t };
      if (o.delay) o.delay *= t;
      return o;
    };
    const out = Array.isArray(config.layers) && config.layers.length ? { ...config, layers: config.layers.map(one) } : one(config);
    if (config.duration != null) out.duration = config.duration * t;
    delete out.vary;
    return { config: out, gain };
  }

  function buildSound(config, destination, time, holdSeconds) {
    const layers = Array.isArray(config.layers) && config.layers.length ? config.layers : [config];
    if (layers.some((l) => l.sample)) return buildSampled(layers, destination, time, holdSeconds);
    const releases = layers.map(l => buildLayer(l, destination, time, holdSeconds));
    // gainNode (for setLoopGain) is the first layer's only.
    return { release: (t) => releases.forEach(r => r.release(t)), gainNode: releases[0]?.gainNode };
  }

  // ── Sample layers: a recording inside a cue ───────────────────────────────────────────────────
  // `{ sample: id, gain, adsr, rate, detune, filter, pan, loop: [a, b], offset, length }`. `sample` is
  // an audio_samples id (the field recordings are client/shared/field-recordings.js). A layer marked
  // `alt: true` is the synth stand-in: it plays only while the recording isn't decoded yet (first
  // use, or no network in a gate), so a cue is never silent. A loop that started on its stand-ins
  // crossfades to the recording when it arrives. The recording is played as it is: no SNES crush.
  // see docs/systems-procedural-audio.md#field-recordings
  const _field = new Map();   // id -> AudioBuffer | Promise | false (failed)
  function fieldBuffer(id) {
    const b = _field.get(id);
    return b instanceof Promise || b === false ? null : (b || null);
  }
  // A recording's bytes out of its base64, by the browser's own decoder where it has one.
  // ⚠ NEVER Uint8Array.from(atob(b64), fn): it calls back for every byte, 60 ms for a 700 KB recording against 0.3 to 4.
  // A room's recordings land together, so walking into a lobby stopped the page for two frames of 120 ms (2026-12-24).
  function bytesOf(b64) {
    if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(b64);
    const bin = atob(b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function loadField(id) {
    if (_field.has(id)) { const b = _field.get(id); return b instanceof Promise ? b : Promise.resolve(b || null); }
    const c = ensureContext();
    if (!c || typeof fetch !== 'function' || typeof atob !== 'function') { _field.set(id, false); return Promise.resolve(null); }
    const p = fetch(`/api/audio/samples/${encodeURIComponent(id)}/data`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        let data = j?.data;
        if (!data) return null;
        const comma = data.indexOf(',');
        if (comma !== -1 && comma < 80) data = data.slice(comma + 1);
        const bytes = bytesOf(data);
        return c.decodeAudioData(bytes.buffer);
      })
      .then((buf) => { _field.set(id, buf || false); return buf || null; })
      .catch(() => { _field.set(id, false); return null; });
    _field.set(id, p);
    return p;
  }
  // Fetch and decode ahead of need, so a call isn't a stand-in the first time.
  function preloadSamples(ids) { return Promise.all((ids || []).map(loadField)); }
  // How loud a stretch of a decoded recording is, every `hop` seconds from `offset` for `length`, each 0..1 of the
  // stretch's loudest: what a face moves its mouth to (a cat's meow, room-cat-sound.js). null until it's decoded.
  const _env = new Map();
  function sampleEnvelope(id, offset = 0, length = 0, hop = 0.02) {
    const k = id + ':' + offset + ':' + length + ':' + hop;
    if (_env.has(k)) return _env.get(k);
    const buf = fieldBuffer(id);
    if (!buf) return null;
    const d = buf.getChannelData(0), sr = buf.sampleRate, n = Math.max(1, Math.ceil((length || buf.duration - offset) / hop));
    const out = new Float32Array(n), w = Math.max(1, Math.round(hop * sr));
    let top = 1e-6;
    for (let i = 0; i < n; i++) {
      const a = Math.round((offset + i * hop) * sr);
      let s = 0;
      for (let j = 0; j < w && a + j < d.length; j++) s += d[a + j] * d[a + j];
      out[i] = Math.sqrt(s / w); top = Math.max(top, out[i]);
    }
    for (let i = 0; i < n; i++) out[i] /= top;
    if (_env.size > 400) _env.clear();
    _env.set(k, out);
    return out;
  }

  // GRAINS: `grain: { every, size, rate: [lo, hi], spread, from, to }` on a sample layer. In place of a loop, short
  // overlapping pieces of the recording taken from anywhere between `from` and `to` seconds, one every `every`
  // seconds and `size` long, each at its own speed and its own place across the stereo (`spread` 0..1). A loop is
  // heard as a loop in a minute; this never comes round again, so eight seconds of a bar is a bar all evening.
  const GRAIN_AHEAD = 0.9;   // seconds laid down ahead of the clock
  function buildGrainLayer(layer, buf, destination, time, holdSeconds) {
    const G = layer.grain, every = Math.max(0.02, G.every ?? 0.12), size = Math.max(0.03, Math.min(2, G.size ?? 0.35));
    const from = Math.max(0, G.from ?? 0), to = Math.max(from + 0.01, Math.min(buf.duration - size - 0.02, G.to ?? buf.duration));
    const [r0, r1] = Array.isArray(G.rate) ? G.rate : [0.96, 1.04], spread = Math.max(0, Math.min(1, G.spread ?? 0.7));
    const adsr = layer.adsr || {}, a = adsr.a ?? 0.4, r = Math.max(0.05, adsr.r ?? 0.6);
    const gain = ctx.createGain();
    let into = gain;
    if (layer.filter?.freq) {
      const f = ctx.createBiquadFilter();
      f.type = layer.filter.type || 'lowpass'; f.frequency.value = layer.filter.freq; f.Q.value = layer.filter.q ?? 0.7;
      f.connect(gain); into = f;
    }
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(layer.gain ?? 1, time + a);
    gain.connect(destination);
    // how many sound at once, so a cloud is as loud as the recording it's from
    const level = 1 / Math.sqrt(Math.max(1, size / every)), end = holdSeconds != null ? time + a + holdSeconds + r : Infinity;
    const c = ctx;
    let next = time, timer = null, over = false;
    // four panners shared by all of them: a grain's place is which one it goes to
    const pans = c.createStereoPanner && spread > 0 ? [-1, -0.35, 0.35, 1].map((x) => { const p = c.createStereoPanner(); p.pan.value = x * spread; p.connect(into); return p; }) : [into];
    const lay = () => {
      timer = null;
      const until = Math.min(end, c.currentTime + GRAIN_AHEAD);
      next = Math.max(next, c.currentTime);
      while (next < until && !over) {
        const s = c.createBufferSource(), g = c.createGain(), k = r0 + Math.random() * (r1 - r0), len = size * (0.8 + Math.random() * 0.4), on = len / k;
        s.buffer = buf;
        s.playbackRate.value = k;
        g.gain.setValueAtTime(0, next);
        g.gain.linearRampToValueAtTime(level, next + on * 0.35);
        g.gain.setValueAtTime(level, next + on * 0.65);
        g.gain.linearRampToValueAtTime(0, next + on);
        s.connect(g).connect(pans[Math.floor(Math.random() * pans.length)]);
        s.start(next, from + Math.random() * Math.max(0, to - from), len + 0.02);
        s.stop(next + on + 0.02);
        next += every * (0.6 + Math.random() * 0.8);
      }
      if (!over && next < end && !_rendering) timer = setTimeout(lay, GRAIN_AHEAD * 450);
    };
    lay();
    const release = (at) => {
      if (over) return;
      over = true;
      if (timer) clearTimeout(timer);
      const t = Math.max(at, c.currentTime);
      gain.gain.cancelScheduledValues(t);
      gain.gain.setTargetAtTime(0, t, r / 4);
      setTimeout(() => { try { gain.disconnect(); } catch { /* gone */ } }, (t - c.currentTime + r * 1.5) * 1000);
    };
    return { release, gainNode: gain };
  }

  function buildSampleLayer(layer, destination, time, holdSeconds) {
    const buf = fieldBuffer(layer.sample);
    if (!buf) return null;
    if (layer.grain) return buildGrainLayer(layer, buf, destination, time + (layer.delay || 0), holdSeconds);
    // `wide` (0..1) on a loop: two of it, half a loop apart and that far left and right. The recordings are mono,
    // and a mono bed sits in the middle of your head; two stretches of the same rain are two sides of a street.
    if (layer.wide > 0 && Array.isArray(layer.loop) && ctx.createStereoPanner) {
      const { wide, ...one } = layer, [a, b] = layer.loop, half = (b - a) / 2, w = Math.min(1, wide), at = layer.offset ?? a + Math.random() * half;
      const sum = ctx.createGain();
      sum.connect(destination);
      const pair = [-1, 1].map((side, i) => buildSampleLayer({ ...one, pan: side * w, offset: at + i * half, gain: (layer.gain ?? 1) * 0.78 }, sum, time, holdSeconds));
      return { release: (t) => pair.forEach((p) => p?.release(t)), gainNode: sum };
    }
    if (layer.delay) time += layer.delay;
    let dest = destination;
    if (Number.isFinite(layer.pan) && layer.pan !== 0 && ctx.createStereoPanner) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, layer.pan));
      p.connect(dest);
      dest = p;
    }
    const gain = ctx.createGain();
    gain.connect(dest);
    let into = gain;
    if (layer.filter?.freq) {
      const f = ctx.createBiquadFilter();
      f.type = layer.filter.type || 'lowpass';
      f.frequency.value = layer.filter.freq;
      f.Q.value = layer.filter.q ?? 0.7;
      f.connect(gain);
      into = f;
      if (_dopSink) _dopSink.push(f.detune);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = layer.rate > 0 ? layer.rate : 1;
    if (layer.detune) src.detune.value = layer.detune;
    if (_dopSink) _dopSink.push(src.detune);
    src.connect(into);
    const adsr = layer.adsr || { a: 0.005, d: 0, s: 1, r: 0.08 };
    const a = adsr.a ?? 0.005, r = Math.max(0.02, adsr.r ?? 0.08), peak = layer.gain ?? 1;
    gain.gain.setValueAtTime(0, time);
    gain.gain.linearRampToValueAtTime(peak, time + a);
    const lp = Array.isArray(layer.loop) ? layer.loop : null;
    let offset = Number(layer.offset) || 0, stopAt = null;
    if (lp) {
      src.loop = true;
      src.loopStart = lp[0];
      src.loopEnd = Math.min(lp[1], buf.duration);
      // a loop starts somewhere in itself, so two copies never phase
      if (layer.offset == null) offset = lp[0] + Math.random() * (src.loopEnd - lp[0]);
    } else {
      const len = layer.length > 0 ? layer.length : buf.duration - offset;
      stopAt = time + len / src.playbackRate.value;
      gain.gain.setValueAtTime(peak, Math.max(time + a, stopAt - r));
      gain.gain.linearRampToValueAtTime(0, stopAt);
    }
    src.start(time, Math.max(0, Math.min(offset, buf.duration - 0.01)));
    if (stopAt != null) src.stop(stopAt + 0.02);
    let released = false;
    function release(at) {
      if (released) return;
      released = true;
      const t = Math.max(at, ctx.currentTime);
      if (stopAt != null && t >= stopAt) return;
      gain.gain.cancelScheduledValues(t);
      gain.gain.setValueAtTime(t <= time + a ? 0 : peak, t);
      gain.gain.linearRampToValueAtTime(0, t + r);
      try { src.stop(t + r + 0.02); } catch { /* already stopping */ }
    }
    if (holdSeconds != null && lp) release(time + a + (adsr.d ?? 0) + holdSeconds);
    return { release, gainNode: gain };
  }

  // A cue with sample layers: the recordings if they're decoded, else the `alt` stand-ins.
  function buildSampled(layers, destination, time, holdSeconds) {
    const samples = layers.filter((l) => l.sample);
    const alts = layers.filter((l) => !l.sample && l.alt);
    const rest = layers.filter((l) => !l.sample && !l.alt);
    // one node over all of it, so setLoopGain moves the recording and the stand-ins alike
    const sum = ctx.createGain();
    sum.connect(destination);
    const ready = samples.every((l) => fieldBuffer(l.sample));
    const live = rest.map((l) => buildLayer(l, sum, time, holdSeconds));
    let parts = ready ? samples.map((l) => buildSampleLayer(l, sum, time, holdSeconds)) : alts.map((l) => buildLayer(l, sum, time, holdSeconds));
    let released = false;
    if (!ready) {
      const wait = Promise.all(samples.map((l) => loadField(l.sample)));
      // a loop changes over when the recording arrives; a one-shot is over by then
      if (holdSeconds == null && !_rendering) {
        const realCtx = ctx;
        wait.then(() => {
          if (released || ctx !== realCtx || !samples.every((l) => fieldBuffer(l.sample))) return;
          const now = ctx.currentTime;
          const fresh = samples.map((l) => buildSampleLayer({ ...l, adsr: { ...(l.adsr || {}), a: Math.max(1.5, l.adsr?.a ?? 0) } }, sum, now, null));
          for (const p of parts) p?.release(now + 0.3);
          parts = fresh;
        });
      }
    }
    return {
      release: (t) => { released = true; for (const p of [...live, ...parts]) p?.release(t); },
      gainNode: sum,
    };
  }

  // Samples: fetched once, decoded, downsampled to snes_rate, bit-crushed, cached by id.
  const _sampleCache = new Map(); // id -> processed AudioBuffer

  async function _processSnes(rawBuffer, snesRate, snesBits) {
    // snesBits 0 plays the decoded audio untouched.
    if (!snesBits) return rawBuffer;

    const ratio = rawBuffer.sampleRate / snesRate;
    const outLen = Math.max(1, Math.ceil(rawBuffer.length / ratio));
    const off = new OfflineAudioContext(1, outLen, snesRate);
    const src = off.createBufferSource();
    src.buffer = rawBuffer;
    src.connect(off.destination);
    src.start(0);
    const lo = await off.startRendering();
    // Bit-crush with TPDF dither (plain rounding gives correlated grain).
    const d = lo.getChannelData(0);
    const step = Math.pow(2, snesBits - 1);
    for (let i = 0; i < d.length; i++) {
      const dither = (Math.random() - Math.random()) / step; // TPDF, ±1 LSB
      const v = Math.round((d[i] + dither) * step) / step;
      d[i] = v < -1 ? -1 : v > 1 ? 1 : v;
    }
    return lo;
  }

  async function loadSample(def) {
    if (_sampleCache.has(def.id)) return _sampleCache.get(def.id);
    const c = ensureContext();
    if (!c) return null;
    try {
      // Locally imported samples carry their base64 inline.
      let data = def.data;
      if (!data) {
        const res = await fetch(`/api/audio/samples/${def.id}/data`);
        const json = await res.json();
        data = json.data;
      }
      if (!data) { console.warn('[audio] loadSample: no data for', def.id); return null; }
      const comma = data.indexOf(',');
      if (comma !== -1) data = data.slice(comma + 1);
      const bytes = bytesOf(data);
      console.log(`[audio] loadSample decoding ${def.id} (${bytes.length} bytes, mime: ${def.mime_type})`);
      const raw = await c.decodeAudioData(bytes.buffer);
      const processed = await _processSnes(raw, def.snes_rate ?? 16000, def.snes_bits ?? 8);
      _sampleCache.set(def.id, processed);
      return processed;
    } catch (e) {
      console.warn('[audio] loadSample failed:', def.id, e.message);
      return null;
    }
  }

  function _noteToMidi(note) {
    if (typeof note === 'number') return note;
    const m = /^([A-G][#b]?)(-?\d+)$/.exec(String(note).trim());
    if (!m) return 60;
    const semitone = NOTE_INDEX[m[1]];
    if (semitone === undefined) return 60;
    return (parseInt(m[2], 10) + 1) * 12 + semitone;
  }

  // Core playback from a pre-decoded buffer. schedTime is an AudioContext timestamp.
  function _playSampleFromBuffer(buf, def, opts, schedTime) {
    const c = ctx;
    if (!c || !buf) return;
    const adsr = def.config?.adsr ?? { a: 0.01, d: 0, s: 1, r: 0.3 };
    const peak = (def.config?.gain ?? 1) * (opts.gain ?? 1);
    const vo = { cost: 0.2 + (opts.position != null ? COST.hrtf : 0), level: Math.min(1, opts.gain ?? 1) };
    const idx = allocateVoice(def.priority ?? 5, vo);
    if (idx === -1) return;

    // MIDI note to playback rate; the warmth lowpass tightens as the pitch rises
    const baseFreq = 440 * Math.pow(2, ((def.base_note ?? 60) - 69) / 12);
    const midiNote = opts.note ?? (def.base_note ?? 60);
    const targetFreq = 440 * Math.pow(2, (midiNote - 69) / 12);
    const rate = targetFreq / baseFreq;

    const gainNode = c.createGain();
    gainNode.gain.setValueAtTime(0, schedTime);
    gainNode.gain.linearRampToValueAtTime(peak, schedTime + (adsr.a ?? 0.01));
    gainNode.gain.linearRampToValueAtTime(peak * (adsr.s ?? 1), schedTime + (adsr.a ?? 0.01) + (adsr.d ?? 0));

    const warmth = c.createBiquadFilter();
    warmth.type = 'lowpass';
    warmth.frequency.value = Math.max(3000, 18000 / rate);

    const srcNode = c.createBufferSource();
    srcNode.buffer = buf;
    srcNode.playbackRate.value = rate;
    // Static detune (cents): MOD finetune. Song vibrato adds on the same param.
    if (def.config?.detune) srcNode.detune.value = def.config.detune;
    if ((def.loop_end ?? 0) > 0) {
      srcNode.loop = true;
      srcNode.loopStart = def.loop_start ?? 0;
      srcNode.loopEnd = def.loop_end;
    }

    const naturalDuration = buf.duration / rate;
    const isLooping = (def.loop_end ?? 0) > 0;
    // 60 ms release floor declicks r:0 samples (every MOD sample).
    const releaseTime = Math.max(0.06, adsr.r ?? 0.3);
    const holdSec = isLooping
      ? (def.config?.duration ?? 4)
      : Math.max(0, naturalDuration - (adsr.a ?? 0.01) - (adsr.d ?? 0) - releaseTime);
    const releaseAt = schedTime + (adsr.a ?? 0.01) + (adsr.d ?? 0) + holdSec;
    const endAt = releaseAt + releaseTime + 0.1;

    srcNode.connect(warmth);

    if ((def.echo_mix ?? 0) > 0) {
      const mix = def.echo_mix;
      const delay = c.createDelay(0.5);
      delay.delayTime.value = 0.18;
      const fb = c.createGain(); fb.gain.value = 0.35;
      const dryGain = c.createGain(); dryGain.gain.value = 1 - mix;
      const wetGain = c.createGain(); wetGain.gain.value = mix;
      warmth.connect(dryGain).connect(gainNode);
      warmth.connect(wetGain).connect(delay);
      delay.connect(fb).connect(delay);
      delay.connect(gainNode);
    } else {
      warmth.connect(gainNode);
    }
    const dest = opts.destination || cueBus(def.category, undefined, opts.outside ?? def.config?.outside);
    const sp = spatialOpen(dest, opts, def.config);
    gainNode.connect(sp ? sp.input : dest);
    spatialBind(sp, [srcNode.detune]);

    srcNode.start(schedTime);
    srcNode.stop(endAt);

    gainNode.gain.setTargetAtTime(0, releaseAt, Math.max(0.01, releaseTime / 3));

    const stopFn = () => {
      gainNode.gain.cancelScheduledValues(c.currentTime);
      gainNode.gain.setTargetAtTime(0, c.currentTime, 0.02);
    };
    const voiceToken = occupyVoice(idx, def.priority ?? 5, stopFn, vo);
    const msUntilFree = Math.max(100, (endAt - c.currentTime + 0.1) * 1000);
    setTimeout(() => { freeVoice(idx, voiceToken); spatialClose(sp); }, msUntilFree);

    // Handle for per-channel monophony (cut) and live song fx state.
    const auxNodes = [];
    return {
      srcNode, gainNode,
      baseRate: rate, basePeak: peak, baseNote: def.base_note ?? 60,
      _rate: rate, _vol: peak, _toneTarget: null,
      attachAux(n) { auxNodes.push(n); },
      move: (pos, vel) => spatialMove(sp, pos, vel),
      cut(atTime) {
        const t = Math.max(atTime, c.currentTime);
        gainNode.gain.cancelScheduledValues(t);
        gainNode.gain.setTargetAtTime(0, t, 0.006);
        try { srcNode.stop(t + 0.05); } catch { /* already stopped */ }
        for (const n of auxNodes) { try { n.stop(t + 0.05); } catch { /* already stopped */ } }
      },
    };
  }

  async function playSample(def, opts = {}) {
    if (!def) return;
    ensureContext();
    const buf = await loadSample(def);
    if (!buf) return;
    return _playSampleFromBuffer(buf, def, opts, ctx.currentTime);
  }

  // `sustain: true` (playSfx) hands the note's ending to the caller.
  // ⚠ A normal cue can't be released later: buildLayer's release() latches, and
  // holdSeconds already calls it at build time.

  const UNHEARD = 0.0006;   // -64 dB

  // When a game cue last started, for ui-sound.js (so a click doesn't get two cues).
  let _lastSfxAt = 0;
  function lastSfxAt() { return _lastSfxAt; }

  // Per room crossed: direct path 1/(1 + dry·rooms), high-shelf cut airDb, and
  // octaves of top end lost through an open way / a shut door.
  const DIST = { dry: 0.45, airDb: 3, openOct: 0.4, shutOct: 1.6 };

  // The source room's convolver, or the listener's reverb via the bus's wet copy
  // when it's the same room. Null for a bus with no reverb.
  function distanceSend(category, room, level) {
    if (!reverbNode || !(level > 0)) return null;
    const bus = busName(category);
    if (bus !== 'sfx' && bus !== 'ambient') return null;
    const g = ctx.createGain();
    if (room && SPACES[room] && room !== _space) {
      g.gain.value = level * SPACES[room].wet;
      g.connect(sourceRoomInput(bus, room));
    } else {
      g.gain.value = level;
      g.connect(_busPath(bus, 'wet'));
    }
    return g;
  }

  // 3D for the GLASS seats. `position` is a send option, never in a cue
  // definition; only the seat sets the listener pose. The rotation is done here,
  // not via AudioListener (Safari's has no AudioParams). Doppler goes as cents
  // into every detune the cue built. HRTF only up to `hrtfCap` voices.
  // see docs/systems-procedural-audio.md#position-and-doppler-in-a-seat
  const SPATIAL = {
    hrtfCap: 6, hrtfCapCompact: 2,
    speed: 343,          // metres per second
    minRatio: 0.5, maxRatio: 2,
    tau: 0.06,           // doppler smoothing, seconds
    moveTau: 0.03,       // position smoothing, seconds: long enough to stop zipper noise
    velTau: 0.12,        // smoothing for a velocity derived from successive positions
  };
  // _settings.spatialAudio. 'hrtf' is 'auto' without the phone cap; 'stereo' has no doppler.
  const SPATIAL_MODES = ['auto', 'hrtf', 'equalpower', 'stereo'];
  const _newListener = () => ({ p: [0, 0, 0], f: [0, 1, 0], u: [0, 0, 1], r: [1, 0, 0], v: [0, 0, 0], mpu: 1, t: null, set: false });
  const _listener = _newListener();
  // ⚠ ONE HEAD, MORE THAN ONE MAP. Walking a room, the street outside is placed in tiles from your feet and the
  // room's own sounds in metres on its plan, both at once. There was one listener, the two took turns setting it,
  // and whatever was placed in the other's map was somewhere else 9 frames in 10. So a pose is for a frame, a sound
  // says which it's in (`frame`, default 'world'), and each is heard against its own.
  const _frames = new Map([['world', _listener]]);
  function _frame(name) {
    const k = name || 'world';
    let L = _frames.get(k);
    if (!L) _frames.set(k, (L = _newListener()));
    return L;
  }
  const _spatial = new Set();
  let _hrtfLive = 0;
  // While a positioned cue builds, buildLayer pushes every detune it makes here.
  let _dopSink = null;
  // `opts.probe(kind, id, node, layer)` during build: 'mod' outputs and 'comp' nodes, for the Rack.
  let _probe = null;

  const _dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const _sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const _cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const _norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]); return l > 1e-9 ? [a[0] / l, a[1] / l, a[2] / l] : null; };
  const _vec = (v, fb) => {
    if (Array.isArray(v)) return [+v[0] || 0, +v[1] || 0, +v[2] || 0];
    if (v && typeof v === 'object') return [+v.x || 0, +v.y || 0, +v.z || 0];
    return fb;
  };
  const _nowS = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;

  function spatialMode() {
    const m = _settings.spatialAudio;
    return SPATIAL_MODES.includes(m) ? m : 'auto';
  }
  function hrtfCap() {
    const m = spatialMode();
    if (m === 'equalpower' || m === 'stereo' || _mono) return 0;
    const compact = m !== 'hrtf' && typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
    // fewer of them on a machine that's running dry, and none at the bottom
    return Math.floor((compact ? SPATIAL.hrtfCapCompact : SPATIAL.hrtfCap) * (_load.k < 0.5 ? 0 : _load.k));
  }

  // A gap over 0.5 s or a speed past 4x sound is a teleport: reset, don't swoop.
  function _trackVelocity(o, p, vel, t) {
    if (vel) { o.v = vel; o.t = t; o.p = p; return; }
    if (o.t != null && o.p) {
      const dt = t - o.t;
      if (dt > 1e-3 && dt < 0.5) {
        const raw = _sub(p, o.p).map(x => x / dt);
        const c = SPATIAL.speed / o.mpu;
        if (Math.hypot(raw[0], raw[1], raw[2]) > c * 4) o.v = [0, 0, 0];
        else {
          const k = 1 - Math.exp(-dt / SPATIAL.velTau);
          o.v = o.v.map((x, i) => x + (raw[i] - x) * k);
        }
      } else if (dt >= 0.5) o.v = [0, 0, 0];
    }
    o.t = t; o.p = p;
  }

  // The seat's camera each frame, in world units. ⚠ `right` defaults to fwd × up
  // (right-handed); a map frame (y south) is left-handed and must pass `right`.
  // `vel` is derived when omitted. Null resets. `frame` is the map the pose is on (see _frames).
  function setListenerPose(pose, frame = 'world') {
    const _listener = _frame(frame);
    if (!pose) {
      Object.assign(_listener, { p: [0, 0, 0], f: [0, 1, 0], u: [0, 0, 1], r: [1, 0, 0], v: [0, 0, 0], t: null, set: false });
      return;
    }
    if (pose.metresPerUnit > 0) _listener.mpu = pose.metresPerUnit;
    const f = _norm(_vec(pose.fwd, _listener.f)) || _listener.f;
    let u = _norm(_vec(pose.up, _listener.u)) || _listener.u;
    const r = _norm(pose.right ? _vec(pose.right, null) : _cross(f, u)) || _listener.r;
    u = _norm(_cross(r, f)) || u;   // square it up against fwd and right
    // a left-handed frame comes out down: keep the caller's sense of up
    if (_dot(u, _vec(pose.up, u)) < 0) u = [-u[0], -u[1], -u[2]];
    _listener.f = f; _listener.u = u; _listener.r = r;
    _trackVelocity(_listener, _vec(pose.pos, _listener.p), pose.vel ? _vec(pose.vel, null) : null, pose.t ?? _nowS());
    _listener.set = true;
    for (const s of _spatial) if (s.L === _listener) _place(s, false);
    _tend();
  }

  // Where a source is for the listener: x right, y up, z forward.
  function _relative(p, _listener) {
    const d = _sub(p, _listener.p);
    return [_dot(d, _listener.r), _dot(d, _listener.u), _dot(d, _listener.f)];
  }

  function _dopplerRatio(s) {
    const _listener = s.L;
    const d = _sub(s.p, _listener.p);
    const u = _norm(d);
    if (!u) return s.ratio;
    const c = SPATIAL.speed / _listener.mpu;
    const vl = _dot(_listener.v, u);   // listener closing on the source: up
    const vs = _dot(s.v, u);           // source moving away: down
    const ratio = (c + vl) / Math.max(c * 0.05, c + vs);
    return Math.max(SPATIAL.minRatio, Math.min(SPATIAL.maxRatio, ratio));
  }

  function _place(s, first) {
    if (!ctx || s.closed) return;
    const t = ctx.currentTime;
    const rel = _relative(s.p, s.L);
    s.rel = rel;
    if (s.lp) {
      const f = _airCut(Math.hypot(rel[0], rel[1], rel[2]) * s.L.mpu * s.air, s.occ), loss = 1 - 0.55 * s.occ;
      if (first) { s.lp.frequency.setValueAtTime(f, t); s.thin.gain.setValueAtTime(loss, t); }
      else { s.lp.frequency.setTargetAtTime(f, t, 0.12); s.thin.gain.setTargetAtTime(loss, t, 0.12); }
    }
    if (s.panner) {
      // Web Audio's frame: x right, y up, -z ahead.
      const xyz = [rel[0], rel[1], -rel[2]];
      if (s.panner.positionX) {
        ['positionX', 'positionY', 'positionZ'].forEach((k, i) => {
          if (first) s.panner[k].setValueAtTime(xyz[i], t);
          else s.panner[k].setTargetAtTime(xyz[i], t, SPATIAL.moveTau);
        });
      } else s.panner.setPosition(xyz[0], xyz[1], xyz[2]);
    } else if (s.stereo) {
      const dist = Math.hypot(rel[0], rel[1], rel[2]);
      const pan = Math.max(-1, Math.min(1, rel[0] / Math.max(dist, s.ref)));
      const att = s.ref / (s.ref + s.rolloff * Math.max(0, dist - s.ref));
      if (first) { s.stereo.pan.setValueAtTime(pan, t); s.att.gain.setValueAtTime(att, t); }
      else { s.stereo.pan.setTargetAtTime(pan, t, SPATIAL.moveTau); s.att.gain.setTargetAtTime(att, t, SPATIAL.moveTau); }
    }
    s.ratio = _dopplerRatio(s);
    if (s.dop) {
      const cents = 1200 * Math.log2(s.ratio) * s.dopAmt;
      if (first) s.dop.offset.setValueAtTime(cents, t);
      else s.dop.offset.setTargetAtTime(cents, t, SPATIAL.tau);
    }
  }

  // What the air and a wall leave of the top: 20 kHz beside you, about 9 at 60 m, 3 at 250 m; and what's behind a
  // building comes round it with nothing over 700 Hz (`occ` 0..1, how much of the way there is wall).
  function _airCut(metres, occ = 0) {
    const f = 20000 / (1 + Math.pow(Math.max(0, metres) / 55, 1.15));
    return Math.max(250, Math.min(ctx.sampleRate * 0.45, f * Math.pow(700 / 20000, occ)));
  }
  // How loud a positioned sound is where the listener is, 0..1, by the panner's own rule
  function _heard(pos, opts, L) {
    const ref = opts.ref > 0 ? opts.ref : 1, roll = opts.rolloff >= 0 ? opts.rolloff : 1, rel = _relative(_vec(pos, [0, 0, 0]), L);
    const d = Math.min(opts.maxDistance > 0 ? opts.maxDistance : 10000, Math.hypot(rel[0], rel[1], rel[2]));
    return ref / (ref + roll * Math.max(0, d - ref));
  }

  // Null when `opts.position` is absent.
  //   opts.frame      whose map the position is on (setListenerPose), default 'world'
  //   opts.air        1: the air takes the top off with distance, as it does; 0 or absent: it doesn't
  //   opts.occlusion  0..1, how much building is in the way; moveLoop and move() can change it
  //   opts.position  where it is, world units
  //   opts.velocity  units per second; left out, derived from move() calls
  //   opts.ref       distance at full level (default 1 unit)
  //   opts.rolloff   inverse-distance rolloff (default 1; 0 leaves level to the caller)
  //   opts.doppler   0..1 scale on the shift, or false; default the cue's own
  //                  config.doppler, else 1
  function spatialOpen(dest, opts, config) {
    if (!opts || opts.position == null || !ctx) return null;
    const mode = spatialMode(), L = _frame(opts.frame);
    const s = {
      L, air: opts.air > 0 ? +opts.air : 0, occ: Math.max(0, Math.min(1, +opts.occlusion || 0)), lp: null, thin: null,
      p: _vec(opts.position, [0, 0, 0]), v: _vec(opts.velocity, [0, 0, 0]), t: _nowS(), mpu: 1,
      ref: opts.ref > 0 ? opts.ref : 1, rolloff: opts.rolloff >= 0 ? opts.rolloff : 1,
      autoVel: opts.velocity == null, ratio: 1, rel: [0, 0, 0],
      panner: null, stereo: null, att: null, dop: null, hrtf: false, closed: false, input: null,
    };
    if (mode !== 'stereo' && ctx.createPanner) {
      const p = ctx.createPanner();
      s.hrtf = _hrtfLive < hrtfCap();
      if (s.hrtf) _hrtfLive++;
      p.panningModel = s.hrtf ? 'HRTF' : 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = s.ref;
      p.rolloffFactor = s.rolloff;
      p.maxDistance = opts.maxDistance > 0 ? opts.maxDistance : 10000;
      p.connect(dest);
      s.panner = p;
      s.input = p;
    } else if (ctx.createStereoPanner) {
      s.att = ctx.createGain();
      s.stereo = ctx.createStereoPanner();
      s.stereo.connect(s.att).connect(dest);
      s.input = s.stereo;
    } else return null;
    // (before the panner, where it's one channel)
    if (s.air > 0 || opts.occlusion != null) {
      s.lp = ctx.createBiquadFilter();
      s.lp.type = 'lowpass';
      s.lp.Q.value = -3.01;
      _slow(s.lp.frequency);
      s.thin = ctx.createGain();
      s.lp.connect(s.thin).connect(s.input);
      s.input = s.lp;
    }
    const amt = opts.doppler === false ? 0 : Number.isFinite(opts.doppler) ? opts.doppler
      : config && config.doppler === false ? 0 : Number.isFinite(config?.doppler) ? config.doppler : 1;
    s.dopAmt = Math.max(0, Math.min(1, amt));
    if (s.dopAmt > 0 && mode !== 'stereo' && ctx.createConstantSource) {
      s.dop = ctx.createConstantSource();
      s.dop.offset.value = 0;
      s.dop.start(ctx.currentTime);
    }
    s.mpu = L.mpu;
    _spatial.add(s);
    _place(s, true);
    return s;
  }
  // Wire the detunes a build collected to the voice's doppler source.
  function spatialBind(s, params) {
    if (!s || !s.dop || !params) return;
    for (const p of params) { try { s.dop.connect(p); } catch { /* a param this browser lacks */ } }
  }
  function spatialMove(s, pos, vel, occlusion) {
    if (!s || s.closed || pos == null) return;
    if (occlusion != null) s.occ = Math.max(0, Math.min(1, +occlusion || 0));
    s.mpu = s.L.mpu;
    _trackVelocity(s, _vec(pos, s.p), vel != null ? _vec(vel, null) : null, _nowS());
    _place(s, false);
  }
  function spatialClose(s) {
    if (!s || s.closed) return;
    s.closed = true;
    _spatial.delete(s);
    if (s.hrtf) _hrtfLive = Math.max(0, _hrtfLive - 1);
    if (s.dop) { try { s.dop.stop(); } catch { /* already stopped */ } }
  }
  // What a positioned voice is doing, for a gate or a debug overlay.
  const spatialState = (s) => (s ? { rel: s.rel.slice(), ratio: s.ratio, cents: s.dop ? 1200 * Math.log2(s.ratio) * s.dopAmt : 0,
    model: s.panner ? (s.hrtf ? 'HRTF' : 'equalpower') : 'stereo', closed: s.closed } : null);
  // Build a cue's layers with the doppler sink open, then wire it.
  function _buildPositioned(s, fn) {
    if (!s || !s.dop) return fn();
    const prev = _dopSink;
    _dopSink = [];
    try { return fn(); } finally { spatialBind(s, _dopSink); _dopSink = prev; }
  }

  // ⚠ NOTHING CAN BE HEARD BEFORE THE FIRST CLICK OR KEY. The browser holds the clock at 0 till then, so a sound started
  // never ends: a page left to load by itself had 1,700 tones and 600 panners waiting in a minute, and played every one
  // of them at once on the first click (2026-12-25). A held sound is still made, so a bed is there when it's let go.
  const notYetHeard = (c) => c.state === 'suspended' && typeof navigator !== 'undefined' && !!navigator.userActivation && !navigator.userActivation.hasBeenActive;

  function playSfx(def, gainMultiplier = 1, opts = {}) {
    const c = init();
    if (!c || !def?.config) return null;
    if (opts.sustain !== true && notYetHeard(c)) return null;
    if (_tvMute && (opts.tv || _isTvCat(def.category))) return null;
    // Too far off or too quiet to be heard: nothing's built for it
    const sustain = opts.sustain === true;
    const level = Math.min(1, Math.max(Math.abs(gainMultiplier), opts.swell ? opts.swell.to : 0) * (opts.position != null ? _heard(opts.position, opts, _frame(opts.frame)) : 1));
    if (!sustain && level < UNHEARD) { vstat.unheard++; return null; }
    const vo = { cost: cueCost(def.config, opts), level };
    // a fresh draw of the cue's `vary` on every play (none without it)
    if (def.config.vary) { const v = varyConfig(def.config); def = { ...def, config: v.config }; gainMultiplier *= v.gain; }
    if (def.category !== 'ui') _lastSfxAt = performance.now();
    const priority = def.priority ?? 5;
    const idx = allocateVoice(priority, vo);
    if (idx === -1) return null; // dropped: everything playing matters more
    // `at`: seconds from now it's wanted, for a sound with a moment of its own to land on (a footfall)
    const time = c.currentTime + Math.max(0, Math.min(0.5, Number(opts.at) || 0));
    const duration = def.config.duration ?? 0.4;
    // `send` overrides the bus's reverb send (0 dry, 1 as sfx/ambient carry).
    let destination = cueBus(def.category, def.config.send ?? opts.send, opts.outside ?? def.config.outside);
    // From another room (server's propagateAudio): `pan` is the doorway, `muffle`
    // the walls, `distance` rooms crossed, `shut` closed doors, `room` the source
    // reverb. ⚠ Send options, never cue keys: they belong to the listener.
    const dist = Math.max(0, Math.min(8, Number(opts.distance) || 0));
    if (dist > 0) {
      // Air: a high shelf, separate from the walls.
      const air = c.createBiquadFilter();
      air.type = 'highshelf';
      air.frequency.value = 2500;
      air.gain.value = -Math.min(15, DIST.airDb * dist);
      // The direct path falls and the reverb doesn't: that reads as distance.
      const dryLevel = 1 / (1 + DIST.dry * dist);
      const dry = c.createGain();
      dry.gain.value = dryLevel;
      air.connect(dry).connect(destination);
      const wet = distanceSend(def.category, opts.room, 1 - dryLevel);
      if (wet) air.connect(wet);
      destination = air;
    }
    const muffle = opts.muffle != null ? opts.muffle
      : dist > 0 ? Math.max(0, dist - (opts.shut || 0)) * DIST.openOct + (opts.shut || 0) * DIST.shutOct : 0;
    if (muffle > 0) {
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      // `muffle` is octaves off the top, floored at 400 Hz.
      lp.frequency.value = Math.max(400, 12000 / Math.pow(2, Math.min(5, muffle)));
      lp.Q.value = 0.5;
      lp.connect(destination);
      destination = lp;
    }
    // A `position` (a GLASS seat's) takes the place of `pan`; see spatialOpen.
    const sp = spatialOpen(destination, opts, def.config);
    if (sp) destination = sp.input;
    else if (opts.pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, opts.pan));
      p.connect(destination);
      destination = p;
    }
    // `swell: { to, time }` ramps gain from gainMultiplier to `to` over `time` s.
    const cut = voiceCut(destination);
    if (gainMultiplier !== 1 || opts.swell) {
      cut.gain.setValueAtTime(gainMultiplier, time);
      if (opts.swell) cut.gain.linearRampToValueAtTime(opts.swell.to, time + Math.max(0.01, opts.swell.time));
    }
    destination = cut;
    const into = def.config.retro ? retroStage(c, def.config.retro, def.config, destination, time + duration + cueTail(def.config)) : destination;
    _probe = typeof opts.probe === 'function' ? opts.probe : null;
    let sound;
    try { sound = _buildPositioned(sp, () => buildSound(def.config, into, time, sustain ? null : duration)); } finally { _probe = null; }
    const voiceToken = occupyVoice(idx, priority, () => cutVoice(cut, sound), vo);
    // `duck` ducks other buses for the cue's duration, or until a held cue releases.
    const dk = def.config.duck;
    const cueDuck = dk ? duck(dk.buses || [], dk.dB ?? -9, {
      attack: dk.attack ?? 0.03, release: dk.release ?? 0.5, hold: sustain ? null : duration,
    }) : null;
    if (sustain) {
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        clearTimeout(capT);
        cueDuck?.release();
        sound.release(c.currentTime);
        const tail = Math.max(...(def.config.layers || [def.config]).map(l => l.adsr?.r ?? 0.15), 0.15);
        setTimeout(() => { freeVoice(idx, voiceToken); spatialClose(sp); }, (tail + 0.1) * 1000);
      };
      // ⚠ Keyups get lost; this cap is the only guard against a stuck drone.
      const capT = setTimeout(end, (opts.maxHold ?? 30) * 1000);
      if (sp) return { release: end, move: (pos, vel, occ) => spatialMove(sp, pos, vel, occ), state: () => spatialState(sp) };
      return { release: end };
    }
    // Hold the slot for the longest per-layer release.
    const tail = Math.max(def.config.adsr?.r ?? 0,
      ...(def.config.layers || []).map(l => (l.delay ?? 0) + (l.adsr?.r ?? 0)), 0.15);
    setTimeout(() => { freeVoice(idx, voiceToken); spatialClose(sp); }, (time - c.currentTime + duration + tail + 0.1) * 1000);
    return sp ? { move: (pos, vel, occ) => spatialMove(sp, pos, vel, occ), state: () => spatialState(sp) } : null;
  }

  // Offline render through playSfx's graph. `ctx` is swapped only for the
  // synchronous build. renderSfx opts: { seconds, sampleRate, gain, channels } (channels: 2 keeps the pans and `wide`).
  function cueTail(config) {
    const layers = Array.isArray(config.layers) && config.layers.length ? config.layers : [config];
    return Math.max(0.15, ...layers.map((l) => (l.delay ?? 0) + (l.adsr?.a ?? 0.01) + (l.adsr?.d ?? 0.05) + (l.adsr?.r ?? 0.15)));
  }
  // `opts.vary`: a seed to render one draw of the cue's `vary`; without it the cue renders as
  // authored, so a render is the same samples every time.
  async function renderSfx(def, opts = {}) {
    const OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    let varied = null;
    if (def && def.config && def.config.vary) varied = Number.isFinite(opts.vary) ? varyConfig(def.config, _rng(opts.vary)) : { config: { ...def.config, vary: undefined }, gain: 1 };
    if (varied) { def = { ...def, config: varied.config }; if (varied.gain !== 1) opts = { ...opts, gain: (opts.gain ?? 1) * varied.gain }; }
    const config = def && def.config;
    if (!OAC || !config) return null;
    const sr = opts.sampleRate || (ctx && ctx.sampleRate) || 48000;
    const duration = config.duration ?? 0.4;
    const seconds = opts.seconds || duration + cueTail(config) + 0.05;
    const off = new OAC(opts.channels === 2 ? 2 : 1, Math.max(1, Math.ceil(sr * seconds)), sr);
    if (config.retro) await loadRetro(off);
    const live = ctx;
    ctx = off; _rendering++;
    try {
      let dest = off.destination;
      if (opts.gain != null && opts.gain !== 1) { const g = off.createGain(); g.gain.value = opts.gain; g.connect(dest); dest = g; }
      const into = config.retro ? retroStage(off, config.retro, config, dest, seconds) : dest;
      buildSound(config, into, 0, duration);
    } finally { ctx = live; _rendering--; }
    return off.startRendering();
  }
  // 16-bit mono WAV bytes from a rendered buffer, for a download link.
  function wavBytes(buffer) {
    const d = buffer.getChannelData(0), n = d.length, sr = buffer.sampleRate;
    const out = new DataView(new ArrayBuffer(44 + n * 2));
    const str = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
    str(0, 'RIFF'); out.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
    out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, 1, true);
    out.setUint32(24, sr, true); out.setUint32(28, sr * 2, true); out.setUint16(32, 2, true); out.setUint16(34, 16, true);
    str(36, 'data'); out.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, d[i])); out.setInt16(44 + i * 2, v < 0 ? v * 32768 : v * 32767, true); }
    return out.buffer;
  }

  // id -> { id, def, opts, priority, fraction, level, pos, live }. ⚠ `live` is null while a loop's asleep (loopSound)
  const activeLoops = new Map();

  // `jitter` is a fraction (0.1 = ±10%) on freq, pitchBend and a struck layer's partials (all by
  // the same factor: the same object, a size up or down); clones, never mutates.
  function _jitterLayers(layers, jitter) {
    const j = jitter || 0;
    return layers.map(l => {
      const c = { ...l };
      const f = 1 + (Math.random() * 2 - 1) * j;
      if (typeof c.freq === 'number') c.freq = c.freq * f;
      if (c.pitchBend?.to) c.pitchBend = { ...c.pitchBend, to: c.pitchBend.to * f };
      if (c.modes?.partials) c.modes = { ...c.modes, partials: c.modes.partials.map((q) => ({ ...q, freq: q.freq * f })) };
      if (c.filter) c.filter = { ...c.filter };
      return c;
    });
  }

  // Bypasses the voice pool: a sparkle must never steal from its own bed. At most SPARKS at once, and half that
  // on a machine that's running dry.
  const SPARKS = 14;
  let _sparks = 0;
  // A SPARKLE SOMEWHERE (`scatter: { near, far, up }`, metres on its spec): each one lands at a place of its own round
  // you, that far off, duller and with more of the street on it the further it is, and stays put while you turn.
  function _scatterInto(sc, dest) {
    const L = _listener, near = Math.max(0.5, sc.near ?? 6), far = Math.max(near, sc.far ?? 40);
    const m = near + Math.pow(Math.random(), 0.7) * (far - near), a = Math.random() * 2 * Math.PI, up = (sc.up ?? 0) * Math.random();
    const k = 1 / L.mpu, x = Math.cos(a) * m * k, y = Math.sin(a) * m * k;
    const sp = spatialOpen(dest, { position: [0, 1, 2].map((i) => L.p[i] + L.r[i] * x + L.f[i] * y + L.u[i] * up * k), ref: near * k, rolloff: 1, air: 1, doppler: false }, null);
    return sp;
  }
  function _playAmbientOneShot(layers, duration, gainMult, category, into = null, scatter = null) {
    const c = ctx;
    if (!c || _sparks >= SPARKS * (_load.k < 0.7 ? 0.5 : 1)) return;
    let destination = into || busFor(category === 'tv' ? 'tv' : 'ambient');
    const sp = scatter ? _scatterInto(scatter, destination) : null;
    if (sp) destination = sp.input;
    _sparks++;
    const life = Math.max(duration ?? 0.2, ...layers.map((l) => (l.delay || 0) + (l.sample ? (l.length || 0) / (l.rate || 1) : 0))) + Math.max(0, ...layers.map((l) => l.adsr?.r ?? 0.15)) + 0.2;
    setTimeout(() => { _sparks = Math.max(0, _sparks - 1); spatialClose(sp); }, life * 1000);
    if (gainMult != null && gainMult !== 1) {
      const g = c.createGain();
      g.gain.value = gainMult;
      g.connect(destination);
      destination = g;
    }
    buildSound({ layers }, destination, c.currentTime, duration ?? 0.2);
  }

  // Random one-shots over a bed. spec: { everyMin, everyMax, prob, gain, duration, jitter, layers }.
  // Returns cancel functions.
  // `into`: the loop's own `whole` gain node, so the one-shots ride the bed's level (a muffled bed's
  // drips are muffled too) instead of landing on the bus at full.
  function _startSparkles(sparkles, category, into = null) {
    const cancels = [];
    for (const spec of sparkles) {
      let timer = null;
      let alive = true;
      const min = spec.everyMin ?? 3;
      const max = spec.everyMax ?? Math.max(min, min * 2.5);
      const schedule = () => {
        if (!alive) return;
        const wait = (min + Math.random() * Math.max(0, max - min)) * 1000;
        timer = setTimeout(() => {
          if (!alive) return;
          if (Math.random() < (spec.prob ?? 1)) {
            const g = (spec.gain ?? 1) * (0.7 + Math.random() * 0.6);
            // `pick: true`: one of its layers each time, not all of them (several takes of one thing)
            const all = spec.layers || [], some = spec.pick && all.length ? [all[Math.floor(Math.random() * all.length)]] : all;
            _playAmbientOneShot(_jitterLayers(some, spec.jitter ?? 0.12), spec.duration, g, category, into, spec.scatter);
          }
          schedule();
        }, wait);
      };
      schedule();
      cancels.push(() => { alive = false; if (timer) clearTimeout(timer); });
    }
    return cancels;
  }

  // `opts.position` (and the rest of spatialOpen's options) places the loop for a
  // GLASS seat; moveLoop moves it each frame.
  // `opts.whole`: the loop goes through one gain node of its own, starting at
  // `opts.gain` (0-1, default 1), and setLoopGain scales that, so every layer
  // follows. Without it setLoopGain reaches the first layer's envelope only.
  //
  // A LOOP IS NEVER LOST. One with no slot, or whose slot went to something that matters more, or that nobody
  // could hear for a few seconds, goes to SLEEP: its nodes go and it stays here with its level and its place,
  // which setLoopGain and moveLoop go on changing. _balanceLoops starts it again, from silent, as soon as there's
  // room and it can be heard. isLooping and loopState answer for it all the while, so a caller that starts a loop
  // needn't watch it. A loop used to be dropped or stolen for good, and nobody but the seats ever looked.
  const SLEEP_S = 5, SLEEP_LEVEL = 0.0008, WAKE_LEVEL = 0.0016, WAKE_FADE = 0.8;
  function loopSound(def, opts = {}) {
    const c = init();
    if (!c || !def) return;
    const id = def.id || def.name;
    if (activeLoops.has(id)) return;
    const wholeDef = !!def.config?.whole && !opts.whole;
    const entry = {
      id, def, opts, priority: def.priority ?? 1, fraction: 1, touched: false, live: null, starting: false, quietAt: 0, asleepAt: 0,
      pos: opts.position ?? null, vel: opts.velocity ?? null, occ: opts.occlusion ?? null, cost: cueCost(def.config, opts),
      // how far up it's meant to be now, a duck included: what it wakes to
      level: wholeDef ? 0 : opts.whole ? Math.max(0, Math.min(1, Number.isFinite(opts.gain) ? opts.gain : 1)) : 1,
    };
    activeLoops.set(id, entry);
    _startLoop(entry, false);
  }

  const _loopHeard = (e) => e.level * (e.pos != null ? _heard(e.pos, e.opts, _frame(e.opts.frame)) : 1);

  // Its nodes, on a slot of its own. False with no room. `waking`: from silent up to its level.
  function _startLoop(entry, waking, steal = true) {
    const c = ctx, { id, def, priority } = entry;
    const opts = entry.pos != null ? { ...entry.opts, position: entry.pos, ...(entry.vel != null ? { velocity: entry.vel } : {}), ...(entry.occ != null ? { occlusion: entry.occ } : {}) } : entry.opts;
    const vo = { loop: true, cost: entry.cost, level: waking ? _loopHeard(entry) : Math.max(0.05, _loopHeard(entry)), steal };
    // (asking for a slot looks round at the loops, this one among them)
    entry.starting = true;
    const idx = allocateVoice(priority, vo);
    entry.starting = false;
    if (idx === -1) { entry.asleepAt ||= _nowS(); return false; }
    const time = c.currentTime;
    // Loops default to the ambient bus. Overrides: 'tv' (TV toggle) and 'sfx'
    // (a held control like a horn is an effect, not a bed).
    const loopCat = def.category === 'tv' || def.category === 'tv_fx' ? def.category : def.category === 'sfx' ? 'sfx' : 'ambient';
    let bus = cueBus(loopCat, def.config?.send, opts.outside ?? def.config?.outside), tvGate = null;
    if (_isTvCat(loopCat) || opts.tv) {
      tvGate = c.createGain(); tvGate.gain.value = _tvMute ? 0 : 1; tvGate.connect(bus);
      _tvLoopGates.add(tvGate); bus = tvGate;
    }
    const sp = spatialOpen(bus, opts, def.config);
    let into = sp ? sp.input : bus, whole = null;
    // A def can ask for `whole` itself (`config.whole: true`), for a server-sent bed whose level the
    // server rides with audio_loop_gain. It starts silent and that first loop gain fades it in.
    const wholeDef = !!def.config?.whole && !opts.whole;
    if (opts.whole || wholeDef) {
      whole = c.createGain();
      whole.gain.setValueAtTime(waking ? entry.level : wholeDef ? 0 : Math.max(0, Math.min(1, Number.isFinite(opts.gain) ? opts.gain : 1)), time);
      whole.connect(into);
      into = whole;
    }
    const cut = voiceCut(into, waking ? 0 : 1);
    if (waking) { cut.gain.setValueAtTime(0, time); cut.gain.linearRampToValueAtTime(1, time + WAKE_FADE); }
    into = cut;
    const sound = _buildPositioned(sp, () => buildSound(def.config || {}, into, time, null));
    const baseGain = whole ? 1 : def.config?.gain ?? 1;
    const sparkleCancels = Array.isArray(def.config?.sparkle) && def.config.sparkle.length
      ? _startSparkles(def.config.sparkle, def.category, cut)
      : null;
    const live = { voiceIdx: idx, release: sound.release, gainNode: whole || sound.gainNode, baseGain, sparkleCancels, sp, tvGate };
    entry.live = live;
    entry.asleepAt = 0; entry.quietAt = 0;
    // stolen, shed or gone quiet: to sleep
    live.token = occupyVoice(idx, priority, () => {
      cutVoice(cut, sound, 0.12);
      if (sparkleCancels) sparkleCancels.forEach(fn => fn());
      _closeLater(sp); _tvLoopGates.delete(tvGate);
      if (entry.live === live) { entry.live = null; entry.asleepAt = _nowS(); vstat.slept++; }
    }, vo);
    // (a plain loop's level is its first layer's own, which its attack has just been scheduled on)
    if (waking && !whole && entry.touched) setLoopGain(id, entry.level, 0.05, true);
    return true;
  }

  // The loops against each other: the ones nobody can hear asleep, the ones that can be heard awake while there's
  // room, and one swap at a time where a sleeping one matters more than the least of those playing.
  function _balanceLoops(now) {
    const waiting = [];
    for (const e of activeLoops.values()) {
      const heard = _loopHeard(e);
      if (e.live) {
        const v = voices[e.live.voiceIdx];
        if (!v || v.token !== e.live.token) continue;
        v.rank = voiceRank(e.priority, heard);
        if (heard >= SLEEP_LEVEL) e.quietAt = 0;
        else if (!e.quietAt) e.quietAt = now;
        else if (now - e.quietAt > SLEEP_S) _drop(e.live.voiceIdx).stop(true);
      } else if (!e.starting && heard >= WAKE_LEVEL && now - e.asleepAt > 0.4) waiting.push([voiceRank(e.priority, heard), e]);
    }
    if (!waiting.length) return;
    waiting.sort((a, b) => b[0] - a[0]);
    let swapped = false;
    for (const [rank, e] of waiting) {
      // (a fifth of the room kept back, or one that was shed is back the moment it's gone)
      if (_load.loops + e.cost <= _room(true) * 0.85 && _startLoop(e, true, false)) { vstat.woken++; continue; }
      if (swapped) continue;
      const at = _weakest(true, rank - 0.5);
      if (at === -1 || ctx.currentTime - voices[at].startedAt < 2) continue;
      _drop(at).stop(true);
      swapped = true;
      if (_startLoop(e, true, false)) vstat.woken++;
    }
  }

  // A positioned voice's panner outlives its release by the release itself.
  function _closeLater(sp) { if (sp) setTimeout(() => spatialClose(sp), 2000); }

  // Move a positioned loop: `pos` in the seat's world units, `vel` optional.
  function moveLoop(id, pos, vel, occlusion) {
    const loop = activeLoops.get(id);
    if (!loop || loop.pos == null || pos == null) return;
    loop.pos = pos; loop.vel = vel ?? null;
    if (occlusion != null) loop.occ = occlusion;
    if (loop.live?.sp) spatialMove(loop.live.sp, pos, vel, occlusion);
  }
  function loopState(id) {
    const e = activeLoops.get(id);
    if (!e || e.pos == null) return null;
    return e.live ? spatialState(e.live.sp) : { rel: _relative(_vec(e.pos, [0, 0, 0]), _frame(e.opts.frame)), ratio: 1, cents: 0, model: 'asleep', closed: false };
  }

  function stopLoop(id) {
    const loop = activeLoops.get(id), live = loop?.live;
    if (!loop) return;
    activeLoops.delete(id);
    if (!live) return;   // asleep: there's nothing of it to stop
    loop.live = null;
    if (live.sparkleCancels) live.sparkleCancels.forEach(fn => fn());
    // on its own release, as it was written
    live.release?.(ctx ? ctx.currentTime : 0);
    freeVoice(live.voiceIdx, live.token);
    _closeLater(live.sp);
    _tvLoopGates.delete(live.tvGate);
  }

  // fraction 0-1 of the loop's own gain. ⚠ Must cancel scheduled values first,
  // or the loop's attack/decay ramp snaps gain back to sustain.
  function setLoopGain(id, fraction, rampSeconds = 0.05, _duck = false) {
    const loop = activeLoops.get(id);
    if (!loop) return;
    loop.level = Math.max(0, Math.min(1, fraction));
    loop.touched = true;
    if (!_duck) loop.fraction = loop.level;
    if (!loop.live) {
      // asleep, and wanted: it needn't wait for the next look round
      if (!loop.starting && _loopHeard(loop) >= WAKE_LEVEL && loop.asleepAt && _nowS() - loop.asleepAt > 0.4 && _load.loops + loop.cost <= _room(true) * 0.85 && _startLoop(loop, true, false)) vstat.woken++;
      return;
    }
    if (!loop.live.gainNode) return;
    const target = loop.live.baseGain * loop.level;
    const now = ctx.currentTime;
    const g = loop.live.gainNode.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.linearRampToValueAtTime(target, now + Math.max(rampSeconds, 0.01));
  }

  const STEPS_PER_BEAT = 4; // one tracker row == a 16th note

  // MOD effects: approximations of ProTracker, tuned by ear. Sample voices only.
  const MOD_TICKS = 6;       // assumed ticks/row (MOD default speed) — arpeggio subdivides the row by this
  const PORTA_SEMI = 0.28;   // semitones/row per porta unit
  const VIB_HZ = 0.55;       // vibrato LFO Hz per rate unit
  const VIB_CENTS = 7;       // vibrato depth (cents) per depth unit

  function applySampleFx(voice, fx, time, rowSeconds) {
    if (!fx || !voice || !voice.srcNode) return;
    const c = ctx;
    const rate = voice.srcNode.playbackRate;
    switch (fx.t) {
      case 'arp': {
        const offs = [0, fx.x, fx.y];
        const tickDur = rowSeconds / MOD_TICKS;
        for (let k = 0; k < MOD_TICKS; k++) {
          rate.setValueAtTime(voice.baseRate * Math.pow(2, offs[k % 3] / 12), time + k * tickDur);
        }
        rate.setValueAtTime(voice.baseRate, time + rowSeconds);
        break;
      }
      case 'porta': {
        if (!fx.speed) break;
        const cur = voice._rate;
        const target = cur * Math.pow(2, (fx.dir * fx.speed * PORTA_SEMI) / 12);
        rate.cancelScheduledValues(time);
        rate.setValueAtTime(cur, time);
        rate.linearRampToValueAtTime(target, time + rowSeconds);
        voice._rate = target;
        break;
      }
      case 'vib': {
        if (!fx.depth) break;
        const lfo = c.createOscillator();
        lfo.frequency.value = Math.max(0.1, fx.rate * VIB_HZ);
        const depth = c.createGain();
        depth.gain.value = fx.depth * VIB_CENTS;
        lfo.connect(depth).connect(voice.srcNode.detune);
        lfo.start(time);
        voice.attachAux(lfo);
        break;
      }
      case 'volslide': {
        if (!fx.up && !fx.down) break;
        const g = voice.gainNode.gain;
        const target = Math.max(0, Math.min(1.5, voice._vol + ((fx.up - fx.down) * MOD_TICKS) / 64));
        g.cancelScheduledValues(time);
        g.setValueAtTime(voice._vol, time);
        g.linearRampToValueAtTime(target, time + rowSeconds);
        voice._vol = target;
        break;
      }
    }
  }

  // A song's rows: which it plays, from where to where, and how long each one is.
  function songShape(def) {
    const channels = (Array.isArray(def.channels) ? def.channels : []).slice(0, MAX_CHANNELS);
    const length = channels.reduce((m, ch) => Math.max(m, ch.length), 0);
    const loopStart = def.loop_start || 0;
    const loopEnd = def.loop_end > loopStart ? def.loop_end : (length - 1);
    const stepSeconds = 60 / (def.tempo || 120) / STEPS_PER_BEAT;
    return { channels, length, loopStart, loopEnd, stepSeconds };
  }

  // Seconds a song played once keeps its player after the last row.
  const SONG_TAIL = 3;

  // One tracker note. Pitch, level and velocity go into EVERY layer (a layered
  // config never reads a top-level `freq`), each moved by its `tune` semitones.
  // `len` holds the note that many rows (release a tenth of a row early);
  // without it a note holds 0.9 of a row past attack and decay.
  function songNote(instrument, step, freq, dest, time, stepSeconds) {
    const base = instrument.config || {};
    const vol = step.vol ?? 1;
    const wave = instrument.waveform || 'square';
    const at = (l) => freq * Math.pow(2, (l.tune || 0) / 12);
    const layers = Array.isArray(base.layers) && base.layers.length
      ? base.layers.map(l => ({ ...l, waveform: l.waveform || wave, freq: at(l) }))
      : [{ ...base, waveform: wave, freq: at(base) }];
    const len = step.len > 0 ? step.len : 0;
    const releases = layers.map(l => {
      l.gain = (l.gain ?? 1) * vol;
      // and as velocity, which reaches the timbre (`fm.bright`)
      l.velocity = vol;
      const ad = (l.adsr?.a ?? 0.01) + (l.adsr?.d ?? 0.05);
      return buildLayer(l, dest, time, len ? Math.max(0, (len - 0.1) * stepSeconds - ad) : stepSeconds * 0.9);
    });
    return { release: (t) => releases.forEach(r => r.release(t)) };
  }

  // opts.once plays through once, rings out, then calls opts.onEnd. opts.offline
  // builds into `ctx` for renderSong: no voice pool, timers or samples.
  function makeSongPlayer(def, outputGain, opts = {}) {
    const c = ctx;
    const { channels, loopStart, loopEnd, stepSeconds } = songShape(def);
    const priority = def.priority ?? 5;
    const once = !!opts.once, offline = !!opts.offline;
    let ringsUntil = 0;   // when the last scheduled note can still be sounding

    // Optional channel_pan (MOD import sets Amiga L-R-R-L).
    const pans = Array.isArray(def.channel_pan) && def.channel_pan.length ? def.channel_pan : null;
    // Headroom only for sample-backed songs, whose full-scale samples clip when summed.
    const sampleBacked = Object.values(def._instrumentsById || {}).some(i => i && i._sampleDef);
    const chComp = sampleBacked ? 1 / Math.sqrt(Math.max(1, channels.length)) : 1;
    const channelGains = channels.map((_, i) => {
      const g = c.createGain();
      g.gain.value = chComp;
      if (pans && pans[i] != null && c.createStereoPanner) {
        const p = c.createStereoPanner();
        p.pan.value = Math.max(-1, Math.min(1, pans[i]));
        g.connect(p); p.connect(outputGain);
      } else {
        g.connect(outputGain);
      }
      return g;
    });
    // Monophonic per channel: a new note cuts the ringing one.
    const channelVoice = channels.map(() => null);
    // Groove. `swing` (0.5 straight .. 0.75) is the share of each eighth the first sixteenth
    // takes, the MPC/Logic convention, so every off-beat sixteenth lands (swing - 0.5) * 2 rows
    // late. A step's `nudge` (-0.25 .. 0.5 rows) moves that one note further: a laid-back
    // snare, a pushed bass. Neither moves the grid, the loop or `len`'s release.
    const swing = Math.max(0.5, Math.min(0.75, Number(def.swing) || 0.5));
    function stepOffset(stepIdx, step) {
      let rows = stepIdx % 2 === 1 ? (swing - 0.5) * 2 : 0;
      if (Number.isFinite(step.nudge)) rows += Math.max(-0.25, Math.min(0.5, step.nudge));
      return rows ? rows * stepSeconds : 0;
    }

    let currentStep = loopStart;
    let nextStepTime = c.currentTime;
    let timer = null;
    let stopped = false;
    let onLoopWrap = null;

    function scheduleStep(stepIdx, rowTime) {
      channels.forEach((ch, chIdx) => {
        const step = ch[stepIdx % ch.length];
        if (!step) return;
        // swing and nudge move the note off the grid; the grid itself keeps time
        const time = Math.max(0, rowTime + stepOffset(stepIdx, step));
        const hasNote = step.note != null;
        const fx = step.fx;
        if (!hasNote && !fx) return;
        const live = channelVoice[chIdx];

        // Tone portamento: slide without retriggering; a note on the row sets the target.
        if (fx && fx.t === 'toneporta' && live && live.srcNode) {
          let target = live._toneTarget;
          if (hasNote) { target = Math.pow(2, (_noteToMidi(step.note) - (live.baseNote ?? 60)) / 12); live._toneTarget = target; }
          if (target != null) {
            const rp = live.srcNode.playbackRate;
            rp.cancelScheduledValues(time);
            rp.setValueAtTime(live._rate, time);
            rp.linearRampToValueAtTime(target, time + stepSeconds);
            live._rate = target;
          }
          return;
        }

        if (!hasNote) {
          if (fx && live) applySampleFx(live, fx, time, stepSeconds);
          return;
        }

        // An unknown instrument id falls back to the code voices (`piano`, `rhodes`...).
        const instrument = (def._instrumentsById && def._instrumentsById[step.instrument])
          || codeVoice(step.instrument)
          || {};
        if (live) { live.cut(time); channelVoice[chIdx] = null; }

        // Samples go through the channel gain (not the sfx bus). Skipped offline:
        // the buffer is decoded on the live context.
        if (instrument._sampleDef) {
          if (offline) return;
          const midi = _noteToMidi(step.note);
          const sampleOpts = { note: midi, gain: step.vol ?? 1, destination: channelGains[chIdx] };
          const onVoice = (v) => { if (v) { channelVoice[chIdx] = v; if (fx) applySampleFx(v, fx, time, stepSeconds); } };
          const cached = _sampleCache.get(instrument._sampleDef.id);
          if (cached) {
            onVoice(_playSampleFromBuffer(cached, instrument._sampleDef, sampleOpts, time));
          } else {
            // first use: this note plays late
            loadSample(instrument._sampleDef).then(buf => {
              if (buf) onVoice(_playSampleFromBuffer(buf, instrument._sampleDef, sampleOpts, c.currentTime));
            });
          }
          return;
        }

        const freq = noteToFreq(step.note);
        if (freq == null) return;
        const rows = step.len > 1 ? step.len : 1;
        ringsUntil = Math.max(ringsUntil, time + rows * stepSeconds + SONG_TAIL);
        const vo = { cost: cueCost(instrument.config || instrument) };
        const idx = offline ? -2 : allocateVoice(priority, vo);
        if (idx === -1) return;
        const sound = songNote(instrument, step, freq, channelGains[chIdx], time, stepSeconds);
        channelVoice[chIdx] = { cut: (t) => sound.release(t), srcNode: null };
        if (offline) return;
        const voiceToken = occupyVoice(idx, priority, () => sound.release(c.currentTime), vo);
        const ms = Math.max(0, (time - c.currentTime) * 1000) + (rows * stepSeconds * 1000) + 200;
        setTimeout(() => freeVoice(idx, voiceToken), ms);
      });
      if (def.onStep && !offline) {
        const delay = Math.max(0, (rowTime - c.currentTime) * 1000);
        const active = channels.map(ch => !!(ch[stepIdx % ch.length]?.note));
        setTimeout(() => def.onStep(stepIdx, active), delay);
      }
    }

    function scheduler() {
      if (stopped) return;
      while (nextStepTime < c.currentTime + 0.1) {
        scheduleStep(currentStep, nextStepTime);
        nextStepTime += stepSeconds;
        currentStep++;
        if (currentStep > loopEnd) {
          if (once) {
            stopped = true;
            clearInterval(timer);
            setTimeout(() => { stop(); opts.onEnd?.(); }, Math.max(0, ringsUntil - c.currentTime) * 1000);
            return;
          }
          currentStep = loopStart;
          if (onLoopWrap) onLoopWrap();
        }
      }
    }

    // Offline: loop start to loop end once, timed from zero.
    function renderAll() {
      for (let i = loopStart; i <= loopEnd; i++) scheduleStep(i, (i - loopStart) * stepSeconds);
    }

    function start() {
      stopped = false;
      nextStepTime = c.currentTime;
      timer = setInterval(scheduler, 25);
    }

    function pause() {
      stopped = true;
      clearInterval(timer);
    }

    function resume() {
      if (!stopped) return;
      start();
    }

    function stop() {
      stopped = true;
      clearInterval(timer);
      // Must cut each live voice: disconnecting alone leaves scheduled tails ringing.
      const now = c.currentTime;
      channelVoice.forEach(v => { if (v && v.cut) { try { v.cut(now); } catch { /* already gone */ } } });
      channelGains.forEach(g => {
        try { g.gain.cancelScheduledValues(now); g.gain.setTargetAtTime(0, now, 0.03); } catch { /* noop */ }
      });
      setTimeout(() => channelGains.forEach(g => { try { g.disconnect(); } catch { /* already disconnected */ } }), 150);
    }

    function setChannelWeight(chIdx, weight) {
      if (!channelGains[chIdx]) return;
      channelGains[chIdx].gain.setTargetAtTime(weight, c.currentTime, 0.2);
    }

    return { start, pause, resume, stop, setChannelWeight, renderAll, set onLoopWrap_(fn) { onLoopWrap = fn; }, gainNode: outputGain };
  }

  let activePlayer = null;
  let pendingNext = null;
  let activeSongId = null;
  let activeOwner = null;

  // A recorded track in the music slot: `def.recording` is a URL to a .qoa file
  // (client/shared/qoa.js, fetched on first use) or anything decodeAudioData reads.
  // Same face as makeSongPlayer (start, stop, pause, resume, gainNode), so the zone
  // theme, the TV and fadeTo treat it as a song. Decoded buffers are kept by URL.
  const _recordingCache = new Map();   // url -> Promise<AudioBuffer>
  function _loadQoaCodec() {
    if (global.QOA) return Promise.resolve();
    return new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = '/shared/qoa.js'; s.onload = ok; s.onerror = () => fail(new Error('qoa.js failed to load'));
      document.head.appendChild(s);
    });
  }
  function loadRecording(url) {
    if (_recordingCache.has(url)) return _recordingCache.get(url);
    const p = (async () => {
      const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
      if (/\.qoa(\?|$)/i.test(url)) {
        await _loadQoaCodec();
        const d = global.QOA.decode(bytes);
        const buf = ctx.createBuffer(d.channels, d.samples, d.sampleRate);
        d.channelData.forEach((data, k) => buf.copyToChannel(data, k));
        return buf;
      }
      return ctx.decodeAudioData(bytes.buffer);
    })();
    p.catch(() => _recordingCache.delete(url));
    _recordingCache.set(url, p);
    return p;
  }
  // A PLAYLIST (`def.recordings`, two or more { src, gain }, from a zone's `flags.music.tracks`): each track plays once
  // through and then another, in a shuffled order that never plays one twice running, so a club isn't one song on
  // a loop. `gain` is the track's own, under `def.gain`, to level tracks mastered at different loudness. A finished
  // track's decoded buffer is let go (it's tens of megabytes) and decoded again when its turn comes round. One track
  // is the old behaviour: looped, from `loopStart`.
  function makeRecordingPlayer(def, outputGain, opts = {}) {
    const c = ctx;
    const list = Array.isArray(def.recordings) && def.recordings.length > 1 ? def.recordings : [{ src: def.recording, gain: 1 }];
    const many = list.length > 1;
    let order = [], at = -1, cur = null, played = 0;
    const shuffle = () => {
      const last = order[order.length - 1];
      order = list.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
      if (order[0] === last) [order[0], order[order.length - 1]] = [order[order.length - 1], order[0]];
      at = -1;
    };
    const nextTrack = () => { if (!many) return list[0]; if (at + 1 >= order.length) shuffle(); return list[order[++at]]; };
    let buf = null, src = null, startedAt = 0, offset = 0, stopped = false, paused = false;
    const level = c.createGain();
    level.gain.value = def.gain ?? 1;
    level.connect(outputGain);
    const trackLevel = c.createGain();
    trackLevel.connect(level);
    const load = (t) => {
      if (many && cur && cur.src !== t.src) _recordingCache.delete(cur.src);
      cur = t; buf = null; offset = 0; played++;
      trackLevel.gain.value = t.gain ?? 1;
      loadRecording(t.src).then((b) => { if (cur === t) { buf = b; begin(); } }, (e) => console.warn('[audio] recording failed:', t.src, e.message));
    };
    const begin = () => {
      if (stopped || paused || !buf) return;
      const node = src = c.createBufferSource();
      node.buffer = buf;
      node.loop = !opts.once && !many;
      if (def.loopStart && !many) node.loopStart = def.loopStart;
      node.connect(trackLevel);
      node.onended = () => {
        if (node !== src || node.loop || paused || stopped) return;
        if (many && !(opts.once && played >= list.length)) { src.disconnect(); src = null; load(nextTrack()); return; }
        stopped = true; opts.onEnd?.();
      };
      startedAt = c.currentTime - offset;
      node.start(0, offset % buf.duration);
    };
    const halt = () => { if (src) { try { src.onended = null; src.stop(); } catch { /* not started */ } src.disconnect(); src = null; } };
    return {
      gainNode: outputGain,
      start() { load(nextTrack()); },
      stop() { stopped = true; halt(); level.disconnect(); },
      pause() { if (!src || paused) return; offset = c.currentTime - startedAt; paused = true; halt(); },
      resume() { if (!paused) return; paused = false; begin(); },
      setChannelWeight() {},
    };
  }
  const _musicPlayer = (def, gain, opts) => (def.recording ? makeRecordingPlayer(def, gain, opts) : makeSongPlayer(def, gain, opts));

  // ── What the music slot is doing, for lights that move to it ──────────────────────────────────────────────────
  // An analyser hangs off each player's own gain, before the music bus, so the player's music volume (or mute)
  // doesn't change what a club's lights see. musicLevels() gives the bass, the mids and the top as 0..1, and `kick`,
  // 0..1, a drum hit, which falls away over about 0.1 s. Null with nothing playing; worked out once a frame however
  // often it's asked.
  // ⚠ LINEAR, AND BETWEEN ITS OWN QUIETEST AND LOUDEST. The byte spectrum is already in decibels, and on a dense mix
  // the bass only moved between 0.75 and 1 of its loudest, so the stage glow sat flat and no kick was ever found.
  // Each band is its amplitude placed between a floor that follows its quiet moments and a peak that follows its loud
  // ones, and a kick is the bass jumping by well over its usual jump (the spectral flux against its own average).
  let _tap = null, _tapBins = null, _tapAt = -1, _tapOut = null;
  const _tapState = { lo: [0, 0, 0], hi: [1e-4, 1e-4, 1e-4], prev: 0, flux: 0.002, kick: 0, kickAt: -1 };
  function _musicTap(c) {
    if (_tap) return _tap;
    _tap = c.createAnalyser(); _tap.fftSize = 1024; _tap.smoothingTimeConstant = 0;
    _tapBins = new Float32Array(_tap.frequencyBinCount);
    // (into a silent node to the destination, so the graph pulls it on every browser)
    const mute = c.createGain(); mute.gain.value = 0; _tap.connect(mute); mute.connect(c.destination);
    return _tap;
  }
  // A dip on what's in the music slot now (dB, 0 to bring it back), over `sec`: a club between sets. It's the
  // track's own gain, so the next track starts at full and a dip never outlives the track it was put on.
  let _dipSong = null;
  function dipMusic(dB = -14, sec = 3) {
    const p = activePlayer;
    if (!ctx || !p) return false;
    const g = p.gainNode.gain, t = ctx.currentTime;
    g.cancelScheduledValues(t); g.setValueAtTime(g.value, t);
    g.linearRampToValueAtTime(dbToGain(Math.min(0, dB)), t + Math.max(0.01, sec));
    _dipSong = dB < 0 ? activeSongId : null;
    return true;
  }
  const musicDipped = () => _dipSong != null && _dipSong === activeSongId;

  // ── The beat, from the drum hits ──────────────────────────────────────────────────────────────────────────────
  // musicBeat() is { beat, bpm, conf }: `beat` counts the track's beats (a whole number on each), `conf` 0..1 how sure.
  // The last BEAT_KEEP seconds of hits (musicLevels' kick) are scored against every period from 80 to 180 bpm: a period
  // scores for each pair of hits a whole number of its beats apart, weighted toward a walking tempo (a dance's beat,
  // not its half-beat, which every hit also fits). The phase is the hits' circular mean round that period. Both move
  // a little at each hit, so a fill or a missed kick doesn't throw it. Null until it's sure enough to dance to.
  const BEAT_KEEP = 6, _beat = { hits: [], period: 0, t0: 0, conf: 0 };
  function _beatHit(now) {
    const B = _beat;
    B.hits.push(now);
    while (B.hits.length && now - B.hits[0] > BEAT_KEEP) B.hits.shift();
    const H = B.hits;
    if (H.length < 6) return;
    let best = 0, bestP = 0;
    for (let P = 0.333; P <= 0.75; P += 0.004) {
      let sc = 0;
      for (let i = 0; i < H.length; i++) for (let j = i + 1; j < H.length; j++) {
        const n = (H[j] - H[i]) / P, e = n - Math.round(n);
        if (Math.round(n) >= 1) sc += Math.exp(-(e * e) / 0.006);
      }
      const prior = Math.exp(-Math.pow(Math.log(P / 0.52), 2) / 0.08);
      if (sc * prior > best) { best = sc * prior; bestP = P; }
    }
    if (!bestP) return;
    // a new tempo is taken outright only when it's far off the one held (a new track), else eased toward
    B.period = !B.period || Math.abs(bestP - B.period) / B.period > 0.12 ? bestP : B.period + (bestP - B.period) * 0.3;
    let cx = 0, cy = 0;
    for (const h of H) { const a = (h / B.period) * 2 * Math.PI; cx += Math.cos(a); cy += Math.sin(a); }
    const fit = Math.hypot(cx, cy) / H.length, ph = Math.atan2(cy, cx) / (2 * Math.PI) * B.period;
    const t0 = !B.conf ? ph : B.t0 + (((ph - B.t0) / B.period - Math.round((ph - B.t0) / B.period)) * B.period) * 0.3;
    B.t0 = t0; B.conf += (Math.min(1, fit * 1.6) - B.conf) * 0.3;
  }
  function musicBeat() {
    const B = _beat;
    if (!ctx || !activePlayer || !B.period) return null;
    const now = ctx.currentTime;
    // a track gone quiet of hits for a few seconds isn't danced to its old beat for long
    const quiet = now - (B.hits[B.hits.length - 1] ?? -1e9), conf = B.conf * (quiet > 3 ? Math.exp(-(quiet - 3) / 3) : 1);
    if (conf < 0.35) return null;
    return { beat: (now - B.t0) / B.period, bpm: 60 / B.period, conf };
  }
  function musicLevels() {
    if (!ctx || !_tap || !activePlayer) return null;
    const now = ctx.currentTime;
    if (_tapOut && now - _tapAt < 0.008) return _tapOut;
    const dt = Math.min(0.1, Math.max(0.001, now - _tapAt)); _tapAt = now;
    _tap.getFloatFrequencyData(_tapBins);
    const hz = ctx.sampleRate / _tap.fftSize, band = (lo, hi) => {
      const a = Math.max(1, Math.round(lo / hz)), b = Math.min(_tapBins.length - 1, Math.round(hi / hz));
      let sum = 0; for (let i = a; i <= b; i++) sum += Math.pow(10, _tapBins[i] / 10);
      return Math.sqrt(sum / (b - a + 1));
    };
    const raw = [band(40, 150), band(250, 2000), band(4000, 12000)], S = _tapState;
    const lv = raw.map((x, i) => {
      // the loudest lets go over about six seconds, the quietest climbs back over about three
      S.hi[i] = Math.max(x, S.hi[i] * Math.exp(-dt / 6));
      S.lo[i] = x < S.lo[i] ? x : S.lo[i] + (x - S.lo[i]) * Math.min(1, dt / 3);
      const span = S.hi[i] - S.lo[i];
      return span > S.hi[i] * 0.05 ? Math.max(0, Math.min(1, (x - S.lo[i]) / span)) : 0.5;
    });
    // the kick: the bass's jump since the last look against its usual jump, no more than five a second
    const jump = Math.max(0, raw[0] - S.prev) / Math.max(1e-6, S.hi[0]); S.prev = raw[0];
    S.flux += (jump - S.flux) * Math.min(1, dt / 1.5);
    if (jump > Math.max(0.06, 2.5 * S.flux) && now - S.kickAt > 0.2) { S.kick = 1; S.kickAt = now; _beatHit(now); }
    else S.kick *= Math.exp(-dt / 0.1);
    _tapOut = { bass: lv[0], mid: lv[1], high: lv[2], kick: S.kick, song: activeSongId };
    return _tapOut;
  }

  // The caller attaches def._instrumentsById = {id: instrumentRow} before
  // playMusic/fadeTo; this engine fetches nothing (a recording fetches its own file).
  function playMusic(def, opts = {}) {
    const c = init();
    if (!c || !def) return;
    // restartIfSame: false skips a re-pushed zone theme that's already playing.
    const songId = def.id ?? def.name ?? null;
    if (opts.restartIfSame === false && activePlayer && activeSongId === songId) return;
    if (activePlayer) activePlayer.stop();
    activeSongId = songId;
    // One global player is shared, so stopMusicOwnedBy needs to know who started it.
    activeOwner = opts.owner ?? null;
    // pre-warm samples so first notes don't stutter
    for (const inst of Object.values(def._instrumentsById || {})) {
      if (inst._sampleDef) loadSample(inst._sampleDef);
    }
    const gain = c.createGain();
    gain.connect(activeOwner === 'tv' ? _tvGate('music') : musicGain);   // a TV's song follows the TV mute
    gain.connect(_musicTap(c));
    // once: the player is let go, so asking again restarts rather than skips
    const player = _musicPlayer(def, gain, {
      once: !!opts.once,
      onEnd: () => { if (activePlayer === player) { activePlayer = null; activeSongId = null; activeOwner = null; } },
    });
    activePlayer = player;
    activePlayer.onLoopWrap_ = () => {
      if (pendingNext) {
        const next = pendingNext;
        pendingNext = null;
        fadeTo(next);
      }
    };
    activePlayer.start();
  }

  // renderSfx's song twin, once through. Synth instruments only. `tail` defaults
  // to SONG_TAIL; `stereo` renders channel_pan (the Node test double is mono).
  async function renderSong(def, opts = {}) {
    const OAC = global.OfflineAudioContext || global.webkitOfflineAudioContext;
    if (!OAC || !def) return null;
    const sr = opts.sampleRate || (ctx && ctx.sampleRate) || 48000;
    const { loopStart, loopEnd, stepSeconds } = songShape(def);
    const seconds = Math.max(0, loopEnd - loopStart + 1) * stepSeconds + (opts.tail ?? SONG_TAIL);
    const off = new OAC(opts.stereo ? 2 : 1, Math.max(1, Math.ceil(sr * seconds)), sr);
    const live = ctx;
    ctx = off; _rendering++;
    try {
      let dest = off.destination;
      if (opts.gain != null && opts.gain !== 1) { const g = off.createGain(); g.gain.value = opts.gain; g.connect(dest); dest = g; }
      makeSongPlayer(def, dest, { offline: true }).renderAll();
    } finally { ctx = live; _rendering--; }
    return off.startRendering();
  }

  function stopMusic() {
    activeSongId = null;
    activeOwner = null;
    if (!activePlayer) return;
    activePlayer.stop();
    activePlayer = null;
  }

  // Stops only if `owner` started what's playing (closing the TV mustn't cut the zone theme).
  function stopMusicOwnedBy(owner) {
    if (!owner || activeOwner !== owner) return false;
    stopMusic();
    return true;
  }

  function pauseMusic() { activePlayer?.pause(); }
  function resumeMusic() { activePlayer?.resume(); }

  function queueMusic(def) { pendingNext = def; }

  function fadeTo(def, durationSec = 2) {
    const c = init();
    if (!c || !def) return;
    const prev = activePlayer;
    const newGain = c.createGain();
    newGain.gain.setValueAtTime(0, c.currentTime);
    newGain.connect(musicGain);
    newGain.connect(_musicTap(c));
    const next = _musicPlayer(def, newGain);
    next.onLoopWrap_ = () => {
      if (pendingNext) { const n = pendingNext; pendingNext = null; fadeTo(n); }
    };
    next.start();
    newGain.gain.linearRampToValueAtTime(1, c.currentTime + durationSec);
    if (prev) {
      prev.gainNode.gain.setValueAtTime(prev.gainNode.gain.value, c.currentTime);
      prev.gainNode.gain.linearRampToValueAtTime(0, c.currentTime + durationSec);
      setTimeout(() => prev.stop(), durationSec * 1000 + 50);
    }
    activePlayer = next;
    activeSongId = def.id ?? def.name ?? null;   // so stopMusicOwnedBy, fadeOutMusic and restartIfSame see what's playing
    activeOwner = null;
  }

  function crossFade(def, durationSec) { fadeTo(def, durationSec); }

  // Fades out what's in the music slot and stops it, only if it's still `songId` (when given), so a scene can let go of
  // its own track without cutting one that has replaced it.
  function fadeOutMusic(durationSec = 2, songId = null) {
    const c = ctx, p = activePlayer;
    if (!c || !p || (songId != null && activeSongId !== songId)) return false;
    activePlayer = null; activeSongId = null; activeOwner = null;
    p.gainNode.gain.setValueAtTime(p.gainNode.gain.value, c.currentTime);
    p.gainNode.gain.linearRampToValueAtTime(0, c.currentTime + durationSec);
    setTimeout(() => p.stop(), durationSec * 1000 + 50);
    return true;
  }

  function setLayerWeight(channelIndex, weight) {
    activePlayer?.setChannelWeight(channelIndex, weight);
  }

  // Dip a loop's gain briefly, then swell back.
  function duckLoop(id, fraction = 0.35, holdSeconds = 0.9, rampSeconds = 0.08) {
    const loop = activeLoops.get(id);
    if (!loop) return;
    // a duck is a fraction OF the loop's level, and it comes back to that level, not to full
    setLoopGain(id, fraction * (loop.fraction ?? 1), rampSeconds, true);
    setTimeout(() => { const l = activeLoops.get(id); if (l) setLoopGain(id, l.fraction ?? 1, 0.4, true); }, holdSeconds * 1000);
  }

  // Master-bus echo send (the cannabis high). Wet only; the dry path is untouched.
  //   setEcho(true, { mix, delay, feedback }) turns it on or retunes
  //   setEcho(false) fades out and tears down
  function setEcho(on, opts = {}) {
    const c = ensureContext();
    if (!c) return;
    if (on) {
      const mix = Math.max(0, Math.min(0.8, opts.mix ?? 0.28));
      if (!echoNodes) {
        const delay = c.createDelay(2.0);
        delay.delayTime.value = opts.delay ?? 0.16;
        const fb = c.createGain(); fb.gain.value = Math.min(0.85, opts.feedback ?? 0.32);
        const wet = c.createGain(); wet.gain.value = 0;
        masterGain.connect(wet);
        wet.connect(delay);
        delay.connect(fb).connect(delay);
        // Into the limiter, not past it: the echo adds to the peak.
        delay.connect(_limiter);
        echoNodes = { wet, delay, fb };
      } else {
        echoNodes.delay.delayTime.setTargetAtTime(opts.delay ?? 0.16, c.currentTime, 0.05);
        echoNodes.fb.gain.setTargetAtTime(Math.min(0.85, opts.feedback ?? 0.32), c.currentTime, 0.05);
      }
      echoNodes.wet.gain.setTargetAtTime(mix, c.currentTime, 0.4);
    } else if (echoNodes) {
      const n = echoNodes;
      echoNodes = null;
      n.wet.gain.setTargetAtTime(0, c.currentTime, 0.5);
      // Disconnect fully after the tail, or toggles orphan nodes on the master bus.
      setTimeout(() => { try { masterGain.disconnect(n.wet); n.wet.disconnect(); n.delay.disconnect(); n.fb.disconnect(); } catch { /* already gone */ } }, 3000);
    }
  }

  // WS audio_stop
  function stop(scope, id) {
    if (scope === 'music') stopMusic();
    else if (scope === 'ambience') { if (id) stopLoop(id); else for (const k of [...activeLoops.keys()]) stopLoop(k); }
  }

  function clearSampleCache(id) {
    if (id) _sampleCache.delete(id);
    else _sampleCache.clear();
  }

  // ── ORACLE — Orthography, Resonance, Accent, Cadence, Lexicon & Emphasis ────
  //
  // The formant speech synth: text to phoneme (lexicon + rules), then phoneme to
  // formants. Tuned in the dev panel's Voice Lab tab.
  // ⚠ Doesn't use buildLayer (see the file header); shares the resonator bank.
  // A narrator's name seeds a deterministic voice. Rides the 'tv' bus.
  const Speech = (function () {
    // Formant loci: place of articulation is heard in how the neighbouring
    // vowel's F2 bends, so each obstruent has a locus the formants glide to.
    const RHOTIC = [470, 1180, 1480];   // an r-coloured vowel's end: /r/ after a vowel (see the loop)
    const GLIDE_RELEASE = { W: 0.045, Y: 0.040, R: 0.040, L: 0.012 };   // s; a vowel's glide out of each
    const LAB = [350, 1000, 2250];   // lips:            P B M F V W — F2 pulled low
    const DEN = [350, 1650, 2600];   // teeth:           TH DH
    const ALV = [350, 1750, 2650];   // alveolar ridge:  T D S Z N L
    const PAL = [350, 1850, 2500];   // post-alveolar:   SH ZH CH JH
    const VEL = [320, 2000, 2350];   // soft palate:     K G NG — the "velar pinch",
                                     //                  F2 and F3 converging
    // Locus equations (Sussman, McCaffrey & Matthews 1991): a consonant's F2 at the
    // vowel edge is k * F2(vowel) + c, a straight line per place, so the place cue
    // bends with the vowel instead of aiming at one fixed point. Labials follow the
    // vowel closely (steep k), alveolars hold near 1800 Hz (shallow k); velars are
    // steep, which gives the front /ɡi/ and back /ɡu/ loci without two tables.
    const LOCUS_EQ = new Map([[LAB, [0.80, 280]], [DEN, [0.50, 900]], [ALV, [0.42, 1100]],
      [PAL, [0.30, 1380]], [VEL, [0.75, 620]]]);
    // `w` blends from the fixed locus (0) to the equation (1). F3 is kept 250 Hz above F2.
    const VEL_SPLIT = 1500;
    const PLACE_NAME = new Map([[LAB, 'LAB'], [DEN, 'DEN'], [ALV, 'ALV'], [PAL, 'PAL'], [VEL, 'VEL']]);
    // `own`: a fitted voice's equations by place name ({ LAB: { k, c } }), over LOCUS_EQ;
    // VEL_F and VEL_B split the velar one by the vowel's frontness.
    function locusEq(lf, vf, w = 1, own = null) {
      let o = own && lf && own[PLACE_NAME.get(lf)];
      // /k g/ are made further forward before a front vowel, so a voice may carry two
      // velar lines, split at F2 1500 Hz (VEL_F before front vowels, VEL_B before back).
      if (own && lf === VEL && vf) o = own[vf[1] >= VEL_SPLIT ? 'VEL_F' : 'VEL_B'] || o;
      const e = lf && vf && w > 0 && (o ? [o.k, o.c] : LOCUS_EQ.get(lf));
      if (!e) return lf;
      const f2 = lf[1] + (e[0] * vf[1] + e[1] - lf[1]) * w;
      return [lf[0], f2, Math.max(lf[2], f2 + 250)];
    }

    // Phoneme inventory: [F1,F2,F3] Hz, type, nominal duration (ms).
    // Types: V vowel, N nasal, L liquid/glide, F fricative, S stop, H aspirate, P pause.
    // lf: formant locus. az: nasal antiformant (what tells M/N/NG murmurs apart).
    // vs: vowel-inherent spectral change, the end of the vowel as ratios of `f`. The
    // short vowels aren't steady: from 20% to 80% of the vowel /ɪ ɛ æ/ centralise and
    // /ʊ/ fronts (Hillenbrand et al. 1995, Nearey & Assmann 1986), and listeners use it.
    const PH = {
      IY:{f:[270,2290,3010],t:'V',d:130}, IH:{f:[390,1990,2550],t:'V',d:100,vs:[1.06,0.93,1]},
      EH:{f:[530,1840,2480],t:'V',d:110,vs:[1.02,0.95,1]}, AE:{f:[660,1720,2410],t:'V',d:140,vs:[1.06,0.90,1]},
      AA:{f:[730,1090,2440],t:'V',d:150}, AO:{f:[570,840,2410],t:'V',d:140},
      UH:{f:[440,1020,2240],t:'V',d:100,vs:[1,1.08,1]}, UW:{f:[300,870,2240],t:'V',d:140,vs:[1,1.06,1]},
      ER:{f:[490,1350,1580],t:'V',d:150}, AH:{f:[640,1190,2390],t:'V',d:90},
      // schwa: never stressed
      AX:{f:[600,1200,2400],t:'V',d:65},
      // RP NURSE /ɜː/: ER with F3 raised (a low F3 is what reads as rhotic)
      ERR:{f:[510,1395,2505],t:'V',d:165},
      // RP GOAT /əʊ/: GA's OW offglide from a central start
      OWR:{f:[525,1365,2505], to:[440,950,2350], t:'V',d:180},
      // RP START and BATH, /ɑː/ ('arms', 'father', 'bath'): AA's back vowel, long. Without it a dropped R left GA's
      // short AA, and 'arms' before its nasal came out as a mumbled 'umz'.
      AAR:{f:[660,1090,2535],t:'V',d:200},
      // RP LOT and CLOTH /ɒ/ (LOTR), TRAP /æ/ open and back of GA's (AER), GOOSE fronted (UWR).
      // RP's vowels here are VCTK's Southern English speakers (tools/voice-fit/out/vctk-accent-fit.json), 2026-12-08.
      LOTR:{f:[515,1145,2515],t:'V',d:110},
      AER:{f:[715,1510,2525],t:'V',d:135,vs:[1.04,0.95,1]},
      UWR:{f:[310,1885,2415],t:'V',d:140},
      // Rural Canadian ('can'), pushed for comedy. AWC/AYC: Canadian raising before a
      // voiceless consonant, the nucleus lifted to mid and backed, so "about" lands near
      // "aboot" and "ice" near "uh-ees". OWC/EYC: the Prairie and Valley near-monophthong
      // GOAT and FACE ("oh" and "eh" held pure).
      AWC:{f:[470,980,2350], to:[350,820,2250], t:'V',d:175},
      AYC:{f:[560,1300,2450], to:[400,1950,2600], t:'V',d:170},
      OWC:{f:[450,820,2400], to:[420,780,2350], t:'V',d:185},
      EYC:{f:[440,1980,2560], to:[400,2080,2620], t:'V',d:180},
      // North West English ('nw'), measured off James's reading of data/voice/rp-recording-script.md
      // (Parts 1 and 2, 'Say ___ again.'), 2026-12-05. TRAP and BATH one open front /a/ (AEN); LOT and CLOTH rounded and short
      // (LOTN); START long and back (AAN); THOUGHT and NORTH close back (AON); GOOSE fronted
      // (UWN); GOAT from a central start gliding back, as his letter O does (OWN: the words' forward glide was heard as GOOSE,
      // 'boats' as 'boots', and cost NIGEL 9 points of Whisper word error); FACE nearly pure (EYN); NURSE mid central
      // (ERN); SQUARE a long /ɛː/ (EHN); PRICE from a back-ish /a/ (AYN); MOUTH from /a/
      // to a short rounded glide (AWN). STRUT is FOOT's UH, so it needs no phone of its own.
      AEN:{f:[660,1265,2605],t:'V',d:115},
      LOTN:{f:[545,975,2585],t:'V',d:115},
      AAN:{f:[605,1025,2560],t:'V',d:190},
      AON:{f:[460,750,2500],t:'V',d:170},
      UWN:{f:[265,1865,2310], to:[265,1785,2310], t:'V',d:150},
      OWN:{f:[480,1325,2395], to:[385,1030,2360], t:'V',d:170},
      EYN:{f:[490,1810,2535], to:[320,2150,2595], t:'V',d:170},
      ERN:{f:[450,1390,2480],t:'V',d:170},
      EHN:{f:[595,1850,2450],t:'V',d:190},
      AYN:{f:[665,1145,2635], to:[510,1640,2455], t:'V',d:170},
      AWN:{f:[685,1190,2480], to:[525,955,2450], t:'V',d:175},
      // ⚠ Offglides stop well short of /i/ or /u/; gliding all the way closes the
      // vowel off like a consonant ("no" heard as "num").
      EY:{f:[530,1840,2480],to:[370,2150,2700],t:'V',d:170},
      AY:{f:[730,1090,2440],to:[430,1850,2550],t:'V',d:180},
      OY:{f:[570,840,2410], to:[430,1800,2500],t:'V',d:180},
      OW:{f:[500,900,2450], to:[420,800,2350], t:'V',d:170},   // starts at /o/, not /ɔ/
      AW:{f:[730,1090,2440],to:[480,1000,2350], t:'V',d:180},
      M:{f:[250,1100,2200],t:'N',d:80,az:1000}, N:{f:[250,1700,2600],t:'N',d:80,az:1800}, NG:{f:[250,2000,2900],t:'N',d:80,az:2900},
      // `df` is dark /l/ (not before a vowel): F2 near a back vowel
      L:{f:[360,1300,2600],df:[430,760,2700],t:'L',d:70,tc:0.020}, R:{f:[330,1060,1450],t:'L',d:80,tc:0.020},
      W:{f:[300,610,2200],t:'L',d:70,tc:0.022},  Y:{f:[270,2290,3010],t:'L',d:60,tc:0.022},
      // `ng`, `nf`, `bg`, `bq`: levels and centres set against VCTK's 110 speakers (docs/proposals/oracle-teacher.md, consonants). `ng`: per-phoneme noise level; sibilants sit low or they shout. Low `nq`
      // keeps /s/ broadband (a narrow band whistles). `fl`: the share of the noise
      // that is flat (high-passed, no peak) beside the band, as Klatt's bypass path:
      // /f v θ ð/ are mostly flat, /ʃ ʒ/ peak at F3 with energy on above it, /s z/
      // are nearly all peak. setNoiseBand keeps each phoneme's level as `ng` set it.
      // (S, F and TH's `ng` raised 2026-11-28 to David's level against the vowel beside them: they
      // were 3.5, 8.1 and 5.4 dB under, tools/voice-fit/measure-consonants.mjs)
      S:{t:'F',d:100,nf:6700,nq:1.3,ng:0.165,vd:0,lf:ALV,sib:1,fl:0.05},  Z:{t:'F',d:95,nf:5600,nq:1.3,ng:0.12,vd:.5,lf:ALV,sib:1,fl:0.05},
      SH:{t:'F',d:115,nf:4000,nq:1.2,ng:0.07,vd:0,lf:PAL,sib:1,fl:0.4},   ZH:{t:'F',d:100,nf:4000,nq:1.2,ng:0.07,vd:.5,lf:PAL,sib:1,fl:0.4},
      F:{t:'F',d:100,nf:5000,nq:0.6,ng:0.033,vd:0,lf:LAB,fl:0.85},  V:{t:'F',d:90,nf:4000,nq:0.6,ng:0.011,vd:.5,lf:LAB,fl:0.85},
      TH:{t:'F',d:100,nf:6000,nq:0.6,ng:0.0205,vd:0,lf:DEN,fl:0.75}, DH:{t:'F',d:80,nf:3200,nq:0.6,ng:0.008,vd:.5,lf:DEN,fl:0.75},
      HH:{t:'H',d:80,nf:2200,nq:0.4,vd:0},
      // A laugh's pulses (laughPhones): a short, breathy vowel after each /h/. HA for "ha",
      // HE for "heh" and "hee".
      HA:{f:[700,1220,2600],t:'V',d:85,laugh:1}, HE:{f:[540,1780,2550],t:'V',d:80,laugh:1},
      CH:{t:'F',d:95,nf:3800,nq:1.2,ng:0.08,vd:0,stopFirst:1,lf:PAL,sib:1,fl:0.4}, JH:{t:'F',d:85,nf:3800,nq:1.2,ng:0.05,vd:.4,stopFirst:1,lf:PAL,sib:1,fl:0.4},
      // asp: voice-onset time, ms (the voiced/voiceless cue). bq: burst Q (low
      // diffuse, high compact; velars compact). bd: burst ms. bg: burst level.
      // see docs/systems-procedural-audio.md#the-burst-had-a-frequency-but-no-shape
      // A labial's burst is diffuse, nothing in front of the lips to ring: part flat (`fl`).
      P:{t:'S',d:90,nf:700,vd:0,lf:LAB,asp:55,bq:0.7,bd:10,bg:0.16,fl:0.2}, B:{t:'S',d:80,nf:550,vd:.4,lf:LAB,asp:8,bq:0.7,bd:8,bg:0.19,fl:0.2},
      T:{t:'S',d:90,nf:4000,vd:0,lf:ALV,asp:65,bq:1.2,bd:12,bg:0.52}, D:{t:'S',d:80,nf:3300,vd:.4,lf:ALV,asp:10,bq:1.2,bd:10,bg:0.26},
      K:{t:'S',d:90,nf:2400,vd:0,lf:VEL,asp:75,bq:1.5,bd:22,bg:0.3}, G:{t:'S',d:80,nf:2000,vd:.4,lf:VEL,asp:14,bq:1.5,bd:18,bg:0.24},
      // Flap: a stop (for the loci) with a voiced tap's timing.
      // glottalised final /t/ before a consonant ("tha' man"): held, never released
      TQ:{t:'S',d:60,nf:4600,vd:0,lf:ALV,asp:0,bd:0,bg:0,gq:1},
      DX:{t:'S',d:28,nf:2600,vd:.7,lf:ALV,asp:0,bg:0.15},
      // a flap that was /t/ ("writer", "get it"): it sounds as DX, but the vowel before it
      // keeps a little of its shortening (Fox and Terbeek 1977), so "beat again" and "bead
      // again" stay apart (`flapT` in segmentDuration)
      DT:{t:'S',d:28,nf:2600,vd:.7,lf:ALV,asp:0,bg:0.15,flapT:1},
      // Pauses. A word gap is barely a gap; each punctuation break has its own
      // length. `term` ends a phrase (re-pitch, declination reset).
      _:{t:'P',d:40},              // word gap
      _M:{t:'P',d:80,minor:1},     // a minor break nobody wrote (placeAccents); lighter than a comma
      _C:{t:'P',d:150},            // comma: the lightest written break
      _L:{t:'P',d:150},            // a comma between list items (markLists): rises further
      _LA:{t:'P',d:40},            // the item before a list's 'and'/'or': rises, barely pauses
      _S:{t:'P',d:260},            // semicolon / colon
      _D:{t:'P',d:190},            // dash
      _PO:{t:'P',d:190},           // open parenthesis: an aside starts (lower, quicker)
      _PC:{t:'P',d:190},           // close parenthesis: it ends
      _E:{t:'P',d:430,term:1},     // ellipsis
      __:{t:'P',d:250,term:1},     // full stop
      _X:{t:'P',d:200,term:1},     // exclamation
      _XX:{t:'P',d:220,term:1},    // "!!" or more (see phraseK in speak)
      _Q:{t:'P',d:290,term:1},     // question: a yes/no or echo question rises
      _QW:{t:'P',d:290,term:1},    // wh-question ("where are you going?"): falls, as a statement does
      _P:{t:'P',d:480,term:1},     // paragraph / line break
    };
    // `_` is a juncture, deliberately NOT a break.
    const isBreak = c => !!(PH[c] && PH[c].t === 'P' && c !== '_');
    const isTerm  = c => !!(PH[c] && PH[c].term);
    const isGap   = c => !!(PH[c] && PH[c].t === 'P');

    // The base vowels: F1 and F2 of one real speaker (a deep Canadian voice, recorded
    // reading data/voice/oracle-recording-script.txt and fitted by tools/voice-fit; since
    // 2026-11-28 refitted to his running speech in Part 3, where the citation words had left
    // front F2 up to 250 Hz high and open F1 up to 95 high: tools/voice-fit/fit-reduction.mjs), with
    // the drift through each vowel (vs) and each diphthong's end (to). Stored at the
    // table's own reference, the speaker over 0.96 (a typical male fshift), so an average
    // man lands on what was measured and every other voice scales from it. F3 stays PH's:
    // the measured F3s ran high, and with them the voice sounded hollow and nasal.
    // Each GA or Canadian voice mixes these into PH by its own `base` (voiceFromName);
    // RP keeps PH. TUNING.baseVowels scales every mix, 0 off. AE's F1 was 534, near EH's, so "plan" came out "plen"; it's 600, Hillenbrand's male /ae/.
    const BASE_VOWELS = {
      IY:{f:[310,2233],vs:[1.021,0.959]}, IH:{f:[436,1639],vs:[1.043,0.955]}, EH:{f:[442,1505],vs:[1.034,0.963]},
      AE:{f:[600,1550],vs:[0.961,0.949]}, AA:{f:[546,1053],vs:[0.98,1.135]}, AO:{f:[567,1058],vs:[0.993,1.106]},
      UH:{f:[431,1347],vs:[0.995,1.077]}, UW:{f:[309,1131],vs:[1,0.979]}, AH:{f:[494,1253],vs:[0.911,1.043]},
      ER:{f:[444,1391],vs:[0.918,0.921]}, EY:{f:[426,1679],to:[332,1890]}, AY:{f:[454,1167],to:[359,1627]},
      OW:{f:[438,900],to:[365,877]}, AW:{f:[434,1491],to:[349,1168]}, OY:{f:[463,877],to:[420,1615]},
    };

    // Hand dictionary; wins over CMU. '*' marks primary stress, AX schwa.
    const DICT = {
      the:'DH AX', a:'AX', of:'AX V', to:'T AX', evening:'* IY V N IH NG',
      soylent:'S * OY L AX N T', coldwater:'K * OW L D W AO T ER', architect:'* AA R K AX T EH K T',
      basin:'B * EY S AX N', basins:'B * EY S AX N Z',
      halcyon:'HH * AE L S IY AX N', deadball:'D * EH D B AO L',
      craniumtrust:'K R * EY N IY AX M T R AH S T', gleamtooth:'G L * IY M T UW TH',
      cyberware:'S * AY B ER W EH R', cybernetic:'S AY B ER N * EH T IH K',
      neonoodles:'N IY OW N * UW D AX L Z', hydrate:'HH * AY D R EY T',
      grimaldi:'G R IH M * AA L D IY', delacroix:'D EH L AX K R W * AA',
      delphine:'D EH L F * IY N', ferraro:'F ER * AA R OW',
      // initialisms stress the LAST letter
      dmv:'D IY EH M V * IY', gdp:'JH IY D IY P * IY', crt:'S IY AA R T * IY',
      // Prefer a productive stem to a compound: compoundLook builds the rest.
      holo:'HH * AA L OW', chem:'K * EH M', cryo:'K R * AY OW',
      nano:'N * AE N OW', mag:'M * AE G', synth:'S * IH N TH',
      cyd:'S * IH D',                   // "Sid", not "Seed"
      echelon:'* EH SH AH L AA N',
      kiyo:'K * IY OW',
      bijou:'B IY ZH * UW',
      merrin:'M * EH R IH N',
      solenne:'S OW L * EH N',
      akerson:'* EY K ER S AX N',       // "Ay-ker-son", not "Ack-er-son"
      auggie:'* AO G IY',               // "AW-ghee"
      vigo:'V * IY G OW',               // "VEE-go"
    };
    function dictLook(w){ return DICT[w] ? DICT[w].split(' ') : null; }

    // Contractions CMUdict lacks that cliticLook can't derive (won't, don't, can't...).
    const CONTRACT = {
      "won't":"W * OW N T",   "can't":"K * AE N T",   "don't":"D * OW N T",
      "shan't":"SH * AE N T", "ain't":"* EY N T",     "y'all":"Y * AO L",
      "let's":"L * EH T S",   "o'clock":"AX K L * AA K",
      "gonna":"G * AO N AX",  "wanna":"W * AA N AX",  "gotta":"G * AA T AX",
      "kinda":"K * AY N D AX","sorta":"S * AO R T AX","outta":"* AW T AX",
      "'em":"AX M",           "'til":"T IH L",        "ma'am":"M * AE M",
    };

    // Stem + clitic; only /s/ inflects, by the plural rule.
    const CLITIC = { m:['M'], ll:['L'], ve:['V'], re:['ER'], d:['D'] };
    function cliticLook(w, stemPh){
      const q = w.indexOf("'");
      if (q < 1) return null;
      const stem = w.slice(0, q), tail = w.slice(q + 1);
      // "isn't" is "is" + /ənt/
      if (tail === 't' && stem.endsWith('n')) {
        const ph = stemPh(stem.slice(0, -1));
        return ph ? [...ph, 'AX', 'N', 'T'] : null;
      }
      const ph = stemPh(stem); if (!ph) return null;
      if (tail === 's') {                       // possessive AND "it's"/"he's" — same rule
        const last = ph[ph.length - 1];
        if (SIBILANT.has(last)) return [...ph, 'IH', 'Z'];
        return [...ph, VOICED_END.has(last) ? 'Z' : 'S'];
      }
      return CLITIC[tail] ? [...ph, ...CLITIC[tail]] : null;
    }

    // Per-utterance lexicon (speak(..., { lex }), e.g. books.pronunciation), checked
    // first. Module-scoped is safe only because text-to-phoneme is synchronous.
    let _lex = null;
    // British accents ('rp', 'nw') keep the yod the dictionary (GA) drops: 'tune' T Y UW N. Only where the spelling has
    // u, ew or eu after t, d or n, so 'too' and 'do' stay as they are. speak sets it with _lex.
    let _yod = false;
    function yodWord(w, ph){
      if (!/[tdn](?:u(?!r)|ew|eu)/.test(w)) return ph;
      const out = ph.slice();
      for (let i = 0; i < out.length; i++){
        if (out[i] !== 'UW') continue;
        let b = i - 1; while (b >= 0 && isMark(out[b])) b--;
        if (b >= 0 && (out[b] === 'T' || out[b] === 'D' || out[b] === 'N') && out[b + 1] !== 'Y') { out.splice(b + 1, 0, 'Y'); i++; }
      }
      return out;
    }
    // Content words said on the channel recently (speak sets it around textToPhonemes);
    // placeAccents leaves the line's words in _said for speak to keep.
    let _given = null, _said = null;
    // Words the packed lexicon gets wrong for speech, for every voice under a caller's own `opt.lex`. "you're" was
    // Y UW R, the long oo of "you" and then an R, which a slow voice drew out into two syllables ("you-er"); the
    // dictionary's other reading, Y UH R, is the one syllable people say. "chaotic" lost its EY, so it ran together; it is spelled out KAY-OT-ick.
    const LEX_FIX = { outta: '* AW T AX V', "you're": 'Y * UH R', youre: 'Y * UH R', combatant: 'K * AA M B AX T AX N T', combatants: 'K * AA M B AX T AX N T S', crafter: 'K R * AE F T ER', chaotic: 'K EY * AA T IH K', chaotically: 'K EY * AA T IH K L IY' };
    function lexLook(w){
      const v = (_lex && _lex[w]) || LEX_FIX[w];
      return v ? String(v).trim().split(/\s+/) : null;
    }

    // CMUdict subset, decoded lazily.
    let CMU = null;
    // ⚠ The game page fetches the lexicon after load (requestCmu). Until then
    // lookups fall to letter rules and nothing is cached.
    let cmuRequested = false;
    function requestCmu(){
      if (cmuRequested || global.CMUDICT || typeof document === 'undefined' || !document.head) return;
      cmuRequested = true;
      const s = document.createElement('script');
      s.src = '/shared/formant-cmudict.js';
      s.async = true;
      s.onerror = () => { cmuRequested = false; };   // let a later lookup try again
      document.head.appendChild(s);
      // and the letter-to-sound trees for the words it lacks
      if (!global.ORACLE_LTS) { const l = document.createElement('script'); l.src = '/shared/oracle-lts.js'; l.async = true; document.head.appendChild(l); }
    }
    if (typeof document !== 'undefined' && typeof addEventListener === 'function') {
      const soon = () => (global.requestIdleCallback || ((f) => setTimeout(f, 1500)))(requestCmu);
      if (document.readyState === 'complete') soon(); else addEventListener('load', soon, { once: true });
    }
    function cmuBuild(){
      const D = global.CMUDICT;
      if (!D) { requestCmu(); return; }
      CMU = new Map();
      CMU._A = D.alpha; CMU._P = D.phones;
      for (const line of D.blob.split('\n')) {
        const sp = line.indexOf(' '); if (sp < 0) continue;
        CMU.set(line.slice(0, sp), line.slice(sp + 1));
      }
    }
    // Stress digits become '*' before a primary vowel; AH0 becomes AX. Other
    // unstressed vowels keep their quality on purpose ("happy", not "happuh").
    function cmuLook(w){
      if (!CMU) cmuBuild();
      if (!CMU) return null;   // lexicon still loading: letter-to-sound takes it
      const enc = CMU.get(w); if (!enc) return null;
      const out = [];
      for (const ch of enc) {
        const tok = CMU._P[CMU._A.indexOf(ch)];
        const m = /^([A-Z]+)([012])$/.exec(tok);
        if (!m) { out.push(tok); continue; }
        if (m[2] === '1') out.push('*');
        // secondary stress, which had been dropped: "afternoon" lost its first beat
        else if (m[2] === '2' && TUNING.secondary > 0) out.push('~');
        out.push(m[1] === 'AH' && m[2] === '0' ? 'AX' : m[1]);
      }
      return out;
    }

    const VOICED_END = new Set(['B','D','G','V','DH','Z','ZH','M','N','NG','L','R','W','Y','JH',
      'IY','IH','EH','AE','AA','AO','UH','UW','ER','AH','EY','AY','OY','OW','AW']);
    const SIBILANT = new Set(['S','Z','SH','ZH','CH','JH']);

    // Letter names as phonemes (the CMU subset lacks some, e.g. "aitch").
    const LETTER_PH = {
      a:'EY', b:'B IY', c:'S IY', d:'D IY', e:'IY', f:'EH F', g:'JH IY',
      h:'EY CH', i:'AY', j:'JH EY', k:'K EY', l:'EH L', m:'EH M', n:'EH N',
      o:'OW', p:'P IY', q:'K Y UW', r:'AA R', s:'EH S', t:'T IY', u:'Y UW',
      v:'V IY', w:'D AH B AX L Y UW', x:'EH K S', y:'W AY', z:'Z IY',
    };

    // Accent on the LAST letter only (en-pee-SEE).
    function spellOut(letters){
      const out = [];
      for (let i = 0; i < letters.length; i++) {
        const ph = LETTER_PH[letters[i]];
        if (!ph) return null;
        const parts = ph.split(' ');
        if (i === letters.length - 1) {
          const v = parts.findIndex(p => VOWELS.has(p));
          if (v >= 0) parts.splice(v, 0, '*');
        }
        out.push(...parts);
      }
      return out;
    }

    // initialism → lexicon → hand dict → CMU → suffix → compound → letter rules.
    // ⚠ Degemination belongs on the OUTPUT: doubles are made where sequences
    // join (table+land), which g2p never sees. Consonants only.
    const DEGEM_VOWEL = /^(AA|AE|AH|AO|AW|AY|EH|ER|EY|IH|IY|OW|OY|UH|UW|AX|ERR|OWR|AAR|LOTR|AER|UWR|AWC|AYC|OWC|EYC|AEN|LOTN|AAN|AON|UWN|OWN|EYN|ERN|EHN|AYN|AWN)$/;
    function pronounceWord(w){
      const ph = pronounceWordRaw(w);
      if (!Array.isArray(ph) || ph.length < 2) return ph;
      const out = ph.filter((p, i) => i === 0 || p !== ph[i - 1] || DEGEM_VOWEL.test(p));
      // A last syllable spelled -id or -it keeps its /ɪ/ ("STOO-pid", "LIM-it", "HAB-it"):
      // the lexicon gave most of them a schwa ("stuhpd"), though it has IH for valid and visit.
      const n = out.length;
      if (n >= 3 && /[a-z]i[dt]$/i.test(String(w)) && out[n - 2] === 'AX' && (out[n - 1] === 'D' || out[n - 1] === 'T') && !isMark(out[n - 3])) out[n - 2] = 'IH';
      return out;
    }
    // Vowel-less words said as sounds, not spelled.
    const INTERJECTION = /^(?:s+h+|p+s+t+|h+m+|m+|b+r+|g+r+|t+s+k+|z+|p+f+t+|c+h+)$/i;
    // A prefix before a hyphen, which the lexicon would read as a word ("re" is the
    // note, /reɪ/). Unstressed: "re-armed" is ree-ARMED.
    const HYPHEN_PREFIX = { re: ['R', 'IY'], pre: ['P', 'R', 'IY'], de: ['D', 'IY'], co: ['K', 'OW'] };
    function pronounceWordRaw(w){
      // Initialisms, first and off the raw token (case is the evidence). ⚠ ALL-CAPS
      // is also a shout, so only an UNKNOWN, short, vowel-poor word is spelled.
      const rawLetters = String(w).replace(/[^A-Za-z]/g, '');
      // A lone capital is a letter name ("Charles B. Hughson", "Plan B"); A and I are words.
      if (rawLetters.length === 1 && /[B-HJ-Z]/.test(rawLetters)) {
        const spelled = spellOut(rawLetters.toLowerCase());
        if (spelled) return spelled;
      }
      if (rawLetters.length >= 2 && rawLetters.length <= 5 && rawLetters === rawLetters.toUpperCase()) {
        const low = rawLetters.toLowerCase();
        const vowels = (low.match(/[aeiouy]/g) || []).length;
        const known = lexLook(low) || dictLook(low) || cmuLook(low);
        if (!known && (vowels <= 1 || rawLetters.length <= 3)) {
          const spelled = spellOut(low);
          if (spelled) return spelled;
        }
      }
      // No vowel letter: an abbreviation whatever its case ("CPhL").
      if (rawLetters.length >= 2 && rawLetters.length <= 6 && !/[aeiouy]/i.test(rawLetters) && !INTERJECTION.test(rawLetters)) {
        const low = rawLetters.toLowerCase();
        if (!(lexLook(low) || dictLook(low) || cmuLook(low))) { const sp = spellOut(low); if (sp) return sp; }
      }
      const raw = String(w);
      w = w.toLowerCase().replace(/[^a-z']/g,'');
      if (!w) return [];
      const x = lexLook(w); if (x) return x;
      const d = dictLook(w); if (d) return _yod ? yodWord(w, d) : d;
      const c = cmuLook(w);  if (c) return _yod ? yodWord(w, c) : c;
      if (CONTRACT[w]) return CONTRACT[w].split(' ');
      // A hyphenated run ("steel-toed", "fifteen-year-old") is its words in turn.
      // Whole, it went to the letter rules as one word and came out as noise.
      const parts = raw.toLowerCase().split('-').map(s => s.replace(/[^a-z']/g, '')).filter(Boolean);
      if (parts.length > 1) return parts.flatMap((s, k) => (k < parts.length - 1 && HYPHEN_PREFIX[s])
        // after a prefix it's the verb ("re-record"), so the prefix reads as "to"
        || homograph(s, HYPHEN_PREFIX[parts[k - 1]] ? 'to' : parts[k - 1] ?? null, parts[k + 1] ?? null) || pronounceWordRaw(s));
      // ⚠ Suffix rules only extend KNOWN stems; an unknown stem goes to g2p whole
      // (a truncated guess breaks syllables: "cyph" made "SIFF-er").
      const stemPh = (s) => lexLook(s) || dictLook(s) || cmuLook(s) || null;
      let m, ph;
      if ((ph = cliticLook(w, stemPh))) return ph;
      // G-dropping ("somethin'"): look up the -ing form, NG becomes N.
      if ((m = /^(.+in)'?$/.exec(w)) && w.length > 3) {
        ph = stemPh(m[1] + 'g');
        if (ph && ph[ph.length-1] === 'NG') return [...ph.slice(0,-1), 'N'];
      }
      // -es after a sibilant is its own syllable
      if ((m = /^(.+(?:s|sh|ch|x|z))es$/.exec(w)) && (ph = stemPh(m[1]))) return [...ph, 'IH', 'Z'];
      if ((m = /^(.+)ies$/.exec(w)) && w.length > 4 && (ph = stemPh(m[1] + 'y'))) return [...ph, 'Z'];
      if ((m=/^(.+?)(s)$/.exec(w)) && w.length>2 && !/(ss|us|is)$/.test(w)) {
        ph = stemPh(m[1]);
        if (ph) { const last = ph[ph.length-1];
          if (SIBILANT.has(last)) return [...ph,'IH','Z'];
          return [...ph, VOICED_END.has(last)?'Z':'S']; }
      }
      // A consonant and "-le" with an ending ("crumpled", "tickled", "bubbles") is always that
      // word and /d/ or /z/, so an unknown stem is safe to read by rule here. Whole, the
      // trees read "crumpled" as "crump-led".
      if ((m = /^(.+[bcdfgkptz])l(ed|es)$/.exec(w)) && w.length > 5 && !stemPh(w.slice(0, -1))) {
        let st = stemPh(m[1] + 'le') || pronounceWordRaw(m[1] + 'le');
        if (st && st.length && (st[st.length - 1] === 'L')) {
          // "-le" after a consonant is always its own syllable (the spelling rules alone drop it)
          if (!VOWELS.has(st[st.length - 2])) st = [...st.slice(0, -1), 'AX', 'L'];
          return [...st, m[2] === 'ed' ? 'D' : 'Z'];
        }
      }
      if ((m=/^(.+?)ed$/.exec(w)) && w.length>3) {
        // try the silent e back ("hoped")
        ph = stemPh(m[1]) || stemPh(m[1]+'e');
        if (ph) { const last = ph[ph.length-1];
          if (last==='T'||last==='D') return [...ph,'IH','D'];
          return [...ph, VOICED_END.has(last)?'D':'T']; }
      }
      if ((m=/^(.+?)ing$/.exec(w)) && w.length>4) {
        ph = stemPh(m[1]) || stemPh(m[1]+'e');
        if (ph) return [...ph,'IH','NG'];
      }
      if ((m=/^(.+?)ly$/.exec(w)) && w.length>3) { ph = stemPh(m[1]); if (ph) return [...ph,'L','IY']; }
      if ((m=/^(.+?)er$/.exec(w)) && w.length>3) { ph = stemPh(m[1]); if (ph) return [...ph,'ER']; }
      if ((ph = compoundLook(w, stemPh))) return ph;
      return g2p(w);
    }

    // Compounds (the game's coinages): split into two KNOWN words, never a guess.
    // The most balanced split wins (first-hit gives "the + rapist"). The second
    // element loses its '*' (accent on the first) but keeps full vowel quality.
    function compoundLook(w, stemPh){
      if (w.length < 6 || w.includes("'")) return null;
      let best = null, bestBalance = 0;
      for (let i = 3; i <= w.length - 3; i++) {
        const balance = Math.min(i, w.length - i);
        if (balance <= bestBalance) continue;        // can't beat what we have
        const a = stemPh(w.slice(0, i)); if (!a) continue;
        const b = stemPh(w.slice(i));    if (!b) continue;
        best = [...a, ...b.filter(p => p !== '*')];
        bestBalance = balance;
      }
      return best;
    }

    // Letter-to-sound trees (oracle-lts.js, built by scripts/voice/build-lts.mjs): one
    // decision tree per letter over the letters either side, trained on the lexicon. On
    // words the lexicon lacks they get 64% right where the rules below get 23%, and a
    // second set puts the stress on the right vowel 86% of the time (guessStress: 82%).
    function ltsPredict(L, w) {
      // A tree walk: feature f < 2W is the letter at that offset; past that it's x[f].
      const walk = (t, i, x) => {
        while (Array.isArray(t)) {
          const f = t[0];
          const v = f < 2 * L.w ? (w[i + (f < L.w ? f - L.w : f - L.w + 1)] ?? '#') : x[f - 2 * L.w];
          const k = t[1][v];
          t = k === undefined ? t[2] : k;
        }
        return t;
      };
      const per = [];   // each letter's phones
      for (let i = 0; i < w.length; i++) {
        const t = L.trees[w[i]];
        per.push(t == null ? [] : (o => o === '_' ? [] : o.split('|'))(walk(t, i)));
      }
      // Stress (L.stress, same walk with vowels before and after as two more features):
      // the vowel letter likeliest to carry it takes the '*'.
      const vl = []; per.forEach((ph, i) => { if (ph.some(p => VOWELS.has(p))) vl.push(i); });
      // a schwa never takes it while the word has a full vowel
      const full = vl.filter(i => per[i].some(p => VOWELS.has(p) && p !== 'AX'));
      let at = -1, best = -1;
      if (L.stress) vl.forEach((i, k) => {
        const t = L.stress[w[i]]; if (t == null || (full.length && !full.includes(i))) return;
        const pr = walk(t, i, [String(Math.min(4, k)), String(Math.min(4, vl.length - 1 - k))]);
        if (pr > best) { best = pr; at = i; }
      });
      const out = [];
      per.forEach((ph, i) => {
        for (const p of ph) { if (i === at && VOWELS.has(p) && !out.includes('*')) out.push('*'); out.push(p); }
      });
      return out;
    }
    // Letter-to-sound fallback: the trees once they've loaded, else left-to-right longest
    // match on the rules.
    function g2p(word){
      word = word.toLowerCase().replace(/[^a-z']/g,'');
      if (!word) return [];
      if (global.ORACLE_LTS) { const ph = ltsPredict(global.ORACLE_LTS, word); if (ph.some(p => VOWELS.has(p))) return ph; }
      const out = []; let i = 0;
      // ⚠ The !!c guard matters: 'aeiou'.includes('') is true past the word's end.
      const isV = c => !!c && 'aeiou'.includes(c);
      const at = k => word[k] || '';
      while (i < word.length) {
        const c = word[i], nx = at(i+1);
        const rest = word.slice(i);
        if (i===0 && c==='k' && nx==='n') { out.push('N'); i+=2; continue; }
        if (i===0 && c==='w' && nx==='r') { out.push('R'); i+=2; continue; }
        if (i===0 && c==='g' && nx==='n') { out.push('N'); i+=2; continue; }
        if (c==='m' && nx==='b' && i+2>=word.length) { out.push('M'); i+=2; continue; }
        if (c==='g' && nx==='n' && i+2>=word.length) { out.push('N'); i+=2; continue; }
        // A final -cia, -tia, -scia or -cious is /ʃə/ ("fascia", "militia", "precious").
        if (i > 0 && /^(sc|c|t)i(as?|ous)$/.test(rest)) {
          out.push('SH', 'AH'); if (rest.endsWith('s')) out.push(rest.endsWith('ous') ? 'S' : 'Z');
          break;
        }
        if (rest === 'ous') { out.push('AH','S'); i+=3; continue; }   // "-ous" is a schwa, never the "ou" of "out"
        if (rest.startsWith('tion')) { out.push('SH','AH','N'); i+=4; continue; }
        if (rest.startsWith('sion')) { out.push('ZH','AH','N'); i+=4; continue; }
        if (rest.startsWith('ough')) { out.push('AO'); i+=4; continue; }
        if (rest.startsWith('igh'))  { out.push('AY'); i+=3; continue; }
        if (rest.startsWith('tch'))  { out.push('CH'); i+=3; continue; }
        if (c==='t' && nx==='h') { out.push(i===0?'TH':'DH'); i+=2; continue; }
        if (c==='s' && nx==='h') { out.push('SH'); i+=2; continue; }
        if (c==='c' && nx==='h') { out.push('CH'); i+=2; continue; }
        if (c==='p' && nx==='h') { out.push('F'); i+=2; continue; }
        if (c==='w' && nx==='h') { out.push('W'); i+=2; continue; }
        if (c==='g' && nx==='h') { i+=2; continue; }
        if (c==='c' && nx==='k') { out.push('K'); i+=2; continue; }
        if (c==='n' && nx==='g' && (i+2>=word.length)) { out.push('NG'); i+=2; continue; }
        if (c==='q' && nx==='u') { out.push('K','W'); i+=2; continue; }
        if (c==='n' && nx==='k') { out.push('NG','K'); i+=2; continue; }
        const vd = { ee:'IY',ea:'IY',oo:'UW',ou:'AW',ow:'OW',oa:'OW',ai:'EY',ay:'EY',
                     oy:'OY',oi:'OY',au:'AO',aw:'AO',ey:'IY',ie:'AY',ue:'UW',ei:'EY' };
        const two = c+nx;
        if (vd[two]) { out.push(vd[two]); i+=2; continue; }
        if (!isV(c) && c===nx) { i++; continue; }
        if (isV(c)) {
          const silentE = (nx && !isV(nx) && at(i+2)==='e' && i+3>=word.length);
          const longMap  = {a:'EY',e:'IY',i:'AY',o:'OW',u:'UW'};
          const shortMap = {a:'AE',e:'EH',i:'IH',o:'AA',u:'AH'};
          if (c==='e' && i===word.length-1 && i>0) { i++; continue; }
          if (silentE) { out.push(longMap[c]); i++; continue; }
          if (c==='o' && nx==='r') { out.push('AO'); i++; continue; }
          if (c==='a' && nx==='r') { out.push('AA'); i++; continue; }
          // ER already is the r: consume both, in a closed syllable only ("hero" keeps its r onset).
          if ((c==='e'||c==='i'||c==='u') && nx==='r' && !isV(at(i+2))) { out.push('ER'); i+=2; continue; }
          // An 'i' before another vowel, or before a 'y' and a vowel, is /i/ ("media",
          // "sodium", "Priya"). Read short, it reduced with the next vowel to two schwas.
          if (c==='i' && (isV(nx) || (nx==='y' && isV(at(i+2))))) { out.push('IY'); i++; continue; }
          out.push(shortMap[c]); i++; continue;
        }
        switch (c) {
          case 'c': out.push((nx==='e'||nx==='i'||nx==='y')?'S':'K'); break;
          case 'g': out.push((nx==='e'||nx==='i'||nx==='y')?'JH':'G'); break;
          case 'j': out.push('JH'); break;
          case 'x': out.push('K','S'); break;
          // 'y': initial /j/, final /i/, medial open /aɪ/ (cyborg) or closed /ɪ/ (gym).
          // Not in isV on purpose. A digraph counts as one consonant ("cypher").
          case 'y': {
            if (i === 0) { out.push('Y'); break; }
            if (i === word.length-1) { out.push('IY'); break; }
            const c1 = at(i+1), c2 = at(i+2);
            // Before a vowel: the glide after a vowel ("Priya"), after a vowel and n
            // ("Onyeka") and in a long name's "-yan" ("Petrosyan"); else /aɪ/ ("cyan",
            // "untying", "pacifying"), and "-yed" is /aɪd/ ("dyed").
            if (isV(c1)) {
              if (word.slice(i) === 'yed' && !isV(at(i-1))) { out.push('AY', 'D'); i += 2; break; }
              const glide = isV(at(i-1)) || (at(i-1) === 'n' && isV(at(i-2))) || (i >= 3 && word.slice(i) === 'yan');
              out.push(glide ? 'Y' : 'AY');
              break;
            }
            const digraph = ['ph','th','ch','sh'].includes(c1 + c2);
            const open = !isV(c1) && (isV(c2) || (digraph && isV(at(i+3))));
            out.push(open ? 'AY' : 'IH');
            break;
          }
          case 'w': out.push('W'); break; case 'r': out.push('R'); break;
          case 'l': out.push('L'); break; case 'h': out.push('HH'); break;
          case "'": break;
          default: { const mm={b:'B',d:'D',f:'F',k:'K',m:'M',n:'N',p:'P',s:'S',t:'T',v:'V',z:'Z'};
                     if (mm[c]) out.push(mm[c]); }
        }
        i++;
      }
return out;
    }

    // Numbers and symbols to words (pronounceWord drops digits). ⚠ Runs BEFORE
    // tokenising, so splitting on '.'/',' can't shred a decimal or grouped number.
    const _ONES = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen'];
    const _TENS = ['','','twenty','thirty','forty','fifty','sixty','seventy','eighty','ninety'];
    function intToWords(n){
      n = Math.floor(n);
      if (n < 20) return _ONES[n];
      if (n < 100) return _TENS[(n/10)|0] + (n%10 ? ' '+_ONES[n%10] : '');
      if (n < 1000) return _ONES[(n/100)|0]+' hundred'+(n%100 ? ' '+intToWords(n%100) : '');
      if (n < 1e6) return intToWords((n/1000)|0)+' thousand'+(n%1000 ? ' '+intToWords(n%1000) : '');
      if (n < 1e9) return intToWords((n/1e6)|0)+' million'+(n%1e6 ? ' '+intToWords(n%1e6) : '');
      return intToWords((n/1e9)|0)+' billion'+(n%1e9 ? ' '+intToWords(n%1e9) : '');
    }
    function numToWords(s){
      if (s.includes('.')) {
        const [ip, fp] = s.split('.');
        const intPart = ip.length ? intToWords(parseInt(ip,10)) : 'zero';
        return intPart+' point '+fp.split('').map(d=>_ONES[+d]).join(' ');
      }
      const n = parseInt(s,10);
      if (!isFinite(n) || n > 999999999999) return s.split('').map(d=>_ONES[+d]||'').join(' ');   // too long: digit by digit
      return intToWords(n);
    }
    // 2026 "twenty twenty six", 2005 "twenty oh five", 1900 "nineteen hundred", 2000 "two thousand"
    function yearToWords(n){
      const hi = (n/100)|0, lo = n%100;
      if (n % 1000 === 0) return intToWords(n);
      if (lo === 0) return intToWords(hi)+' hundred';
      if (lo < 10) return intToWords(hi)+' oh '+_ONES[lo];
      return intToWords(hi)+' '+intToWords(lo);
    }
    // Inflects only the last word: 21 "twenty first".
    const _ORD = { one:'first', two:'second', three:'third', five:'fifth', eight:'eighth', nine:'ninth', twelve:'twelfth' };
    function ordinalToWords(n){
      const w = intToWords(n).split(' '), last = w[w.length-1];
      w[w.length-1] = _ORD[last] || (last.endsWith('y') ? last.slice(0,-1)+'ieth' : last+'th');
      return w.join(' ');
    }
    // ⚠ Abbreviations read as words: CMUdict's `dr` is DRIVE. "St" before a
    // capitalised word is Saint, otherwise Street.
    const ABBREV_WORD = {
      dr:'doctor', mr:'mister', mrs:'missus', ms:'miz', jr:'junior', sr:'senior',
      prof:'professor', sgt:'sergeant', lt:'lieutenant', capt:'captain',
      col:'colonel', gen:'general', vs:'versus', approx:'approximately',
      dept:'department', inc:'incorporated', ltd:'limited', etc:'et cetera',
    };
    function expandAbbrev(text){
      return String(text)
        // with or without its full stop ("St Garneau")
        .replace(/\bSt\.?\s+(?=[A-Z][a-z])/g, ' Saint ')
        .replace(/\bSt\./g, ' Street ')
        .replace(/\b([A-Za-z]+)\./g, (m, w) => {
          const full = ABBREV_WORD[w.toLowerCase()];
          return full ? ' ' + full + ' ' : m;
        });
    }

    // Flite's token rules (us_text.c) as a checklist: money, decades, fractions,
    // am/pm, phone numbers, ranges, units, regnal numerals. Each pass needs a digit
    // (or a numeral after a name), so prose is untouched.
    const pluralWord = (s) => s.replace(/(\w+)$/, w => /y$/.test(w) ? w.slice(0, -1) + 'ies' : /x$/.test(w) ? w + 'es' : w + 's');
    const plu = (n, one, many) => (n === '1' || n === 1 ? one : many);
    const MONEY = { '$': ['dollar', 'dollars', 'cent', 'cents'], '£': ['pound', 'pounds', 'penny', 'pence'], '€': ['euro', 'euros', 'cent', 'cents'] };
    const UNIT = { km: ['kilometre', 'kilometres'], kg: ['kilogram', 'kilograms'], mph: ['mile per hour', 'miles per hour'],
      kph: ['kilometre per hour', 'kilometres per hour'], cm: ['centimetre', 'centimetres'], mm: ['millimetre', 'millimetres'],
      m: ['metre', 'metres'], ft: ['foot', 'feet'], lb: ['pound', 'pounds'], lbs: ['pound', 'pounds'] };
    const SCALE = { k: 'thousand', K: 'thousand', M: 'million', B: 'billion' };
    const FRAC = { 2: ['half', 'halves'], 4: ['quarter', 'quarters'] };
    const MONTH = { jan: 'January', feb: 'February', mar: 'March', apr: 'April', jun: 'June', jul: 'July', aug: 'August',
      sep: 'September', sept: 'September', oct: 'October', nov: 'November', dec: 'December' };
    const ROMAN_V = { I: 1, V: 5, X: 10, L: 50 };
    const romanValue = (r) => { let n = 0; for (let i = 0; i < r.length; i++) { const v = ROMAN_V[r[i]], nx = ROMAN_V[r[i + 1]] || 0; n += v < nx ? -v : v; } return n; };
    // After these a numeral is a count ("Chapter Four"); after any other name it's a regnal ("Henry the Eighth").
    const ROMAN_COUNT = /^(?:chapter|part|act|book|volume|vol|war|phase|section|level|mark|mk|scene|stage|season|episode|unit|block|wing|tier|class|type)$/i;
    function flitePasses(t){
      return t
        .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b/g, ' $1 $2 $3 ')                         // a date: its numbers in turn
        .replace(/\b24\/7\b/g, ' twenty four seven ')
        .replace(/\b(\d{1,2})\/(\d{1,2})\b/g, (m, a, b) => {
          const n = +a, d = +b;
          if (!(d >= 2 && d <= 12 && n >= 1 && n < d)) return ' ' + a + ' over ' + b + ' ';
          const den = FRAC[d] || [ordinalToWords(d), pluralWord(ordinalToWords(d))];
          if (n === 1 && d === 2) return ' half ';
          return ' ' + intToWords(n) + ' ' + plu(n, den[0], den[1]) + ' ';
        })
        .replace(/([$£€])\s*(\d[\d,]*)(?:\.(\d\d))?(?![\d.]*[kKMB]\b)/g, (m, c, d, cc) => {
          const [one, many, cOne, cMany] = MONEY[c], n = d.replace(/,/g, '');
          let s = ' ' + n + ' ' + plu(n, one, many);
          if (cc && +cc) s += ' ' + (+cc) + ' ' + plu(+cc, cOne, cMany);
          return s + ' ';
        })
        .replace(/([$£€])\s*(\d+(?:\.\d+)?)\s*([kKMB])\b/g, (m, c, d, k) => ' ' + d + ' ' + SCALE[k] + ' ' + MONEY[c][1] + ' ')
        .replace(/(\d+)\s*¢/g, (m, d) => ' ' + d + ' ' + plu(d, 'cent', 'cents') + ' ')
        .replace(/\b(\d{1,2})(?::([0-5]\d))?\s*([ap])\.?m\.?(?![a-z])/gi, (m, h, mm, ap) =>
          ' ' + intToWords(+h) + (mm && mm !== '00' ? ' ' + (+mm < 10 ? 'oh ' + intToWords(+mm) : intToWords(+mm)) : '') + (/a/i.test(ap) ? ' ay em ' : ' pee em '))
        .replace(/\b(\d{3})-(\d{3})-(\d{4})\b|\b(\d{3})-(\d{4})\b/g, (m) => ' ' + m.replace(/-/g, ' ').split('').map(c => c === ' ' ? ',' : _ONES[+c]).join(' ') + ' ')
        // a rising range before a word ("10-15 people"); a score ("won 3-2") keeps its dash
        .replace(/(?<![-\d])\b(\d+)\s*[-–]\s*(\d+)\b(?![-\d])(?=\s+[a-z])/g, (m, a, b) => (+a < +b ? ' ' + a + ' to ' + b + ' ' : m))
        .replace(/(^|[\s(])[-−](?=\d)/g, '$1 minus ')
        .replace(/\b(\d+(?:\.\d+)?)\s*([kKMB])\b/g, (m, d, k) => ' ' + d + ' ' + SCALE[k] + ' ')
        .replace(/\b(\d+(?:\.\d+)?)\s?(km|kg|mph|kph|cm|mm|ft|lbs?|m)\b(?!['’]?\w)/g, (m, d, u) => ' ' + d + ' ' + plu(d, UNIT[u][0], UNIT[u][1]) + ' ')
        // decades and plural numbers: the 1990s, the '90s, 1000s
        .replace(/\b(1[0-9]|20)(\d)0['’]?s\b/g, (m, c, d) => ' ' + pluralWord(yearToWords(+(c + d + '0')).replace(/^one (?=thousand)/, '')) + ' ')
        .replace(/(?:['’]|\b)([1-9])0['’]?s\b/g, (m, d) => ' ' + pluralWord(_TENS[+d] || 'ten') + ' ')
        .replace(/\b(\d+)['’]?s\b/g, (m, d) => ' ' + pluralWord(numToWords(d).replace(/^one (?=hundred|thousand|million|billion)/, '')) + ' ')
        .replace(/\bNo\.?\s*(?=\d)/g, ' number ')
        .replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\.?\s+(?=\d)/g, (m, mo) => ' ' + MONTH[mo.toLowerCase()] + ' ')
        .replace(/\b(Ave|Rd|Blvd)\./g, (m, a) => ' ' + { Ave: 'Avenue', Rd: 'Road', Blvd: 'Boulevard' }[a] + ' ')
        .replace(/\b([A-Z][a-z]+)\s+([IVXL]{1,6})\b(?![a-z'’])/g, (m, name, r) => {
          if (!/^(?:X{0,3})(?:IX|IV|V?I{0,3})$/.test(r) && !/^L?X{0,3}(?:IX|IV|V?I{0,3})$/.test(r)) return m;
          const n = romanValue(r); if (!n) return m;
          if (ROMAN_COUNT.test(name)) return name + ' ' + intToWords(n);
          if (r.length < 2) return m;   // "Plan X", "Vitamin C" stay letters
          return name + ' the ' + ordinalToWords(n);
        });
    }

    function expandNumbers(text){
      return flitePasses(expandAbbrev(text))
        .replace(/°\s*([CF])\b/g, (m,u)=>' degrees '+(u==='C'?'celsius':'fahrenheit')+' ')   // 72°F → "degrees fahrenheit"
        .replace(/°/g, ' degrees ')
        .replace(/%/g, ' percent ')
        // ₵ is postfixed: "nine hundred credits"
        .replace(/₵\s*([\d,]+(?:\.\d+)?)/g, ' $1 credits ')
        .replace(/₵/g, ' credits ')
        // `#` and `x` only next to a digit, so prose and the letter x are untouched.
        .replace(/&/g, ' and ')
        .replace(/#\s*(?=\d)/g, ' number ')
        .replace(/(?<=\d)\s*[x×]\s*(?=\d)/gi, ' times ')
        .replace(/(?<=^|\s)[x×](?=\d)/gi, ' times ')      // quantity chips are written "x2"
        .replace(/(?<=\s|^)\+\s*(?=\d)/g, ' plus ')
        // Clock times, before the number pass and before ':' becomes a break. Before
        // "left"/"to go" it's a game clock (a length, not a time of day).
        .replace(/\b(\d{1,2}):([0-5]\d)(?=\s+(?:left|to go|remaining|to play)\b)/g, (m, mm, ss) => {
          if (+mm === 0) return ' ' + intToWords(+ss) + (+ss === 1 ? ' second ' : ' seconds ');
          if (ss === '00') return ' ' + intToWords(+mm) + (+mm === 1 ? ' minute ' : ' minutes ');
          return ' ' + intToWords(+mm) + ' ' + intToWords(+ss) + ' ';
        })
        .replace(/\b(\d{1,2}):([0-5]\d)\b/g, (m, h, mm) => {
          const hr = intToWords(+h);
          if (mm === '00') return ' ' + hr + " o'clock ";
          return ' ' + hr + ' ' + (+mm < 10 ? 'oh ' + intToWords(+mm) : intToWords(+mm)) + ' ';
        })
        .replace(/(\d+)(?:st|nd|rd|th)\b/gi, (m,d)=>' '+ordinalToWords(parseInt(d,10))+' ')
        // Years 1000-2099 as pairs; the '.' guards leave decimals to the decimal pass.
        .replace(/\b\d{4}\b/g, (m,off,s)=>{ const n=+m; return (n>=1000 && n<=2099 && s[off-1]!=='.' && s[off+4]!=='.') ? ' '+yearToWords(n)+' ' : m; })
        // A bare three-place decimal is a batting average, said the way a booth says it:
        // .245 "two forty five", .305 "three oh five", .300 "three hundred".
        .replace(/(?<![\d.])\.(\d)(\d\d)\b/g, (m, a, bc) => {
          if (+a === 0) return ' ' + (+bc === 0 ? 'zero' : intToWords(+bc)) + ' ';
          if (bc === '00') return ' ' + intToWords(+a) + ' hundred ';
          return ' ' + intToWords(+a) + ' ' + (bc[0] === '0' ? 'oh ' + intToWords(+bc[1]) : intToWords(+bc)) + ' ';
        })
        .replace(/(\d),(?=\d)/g, '$1')                    // strip thousands separators
        .replace(/\d+(?:\.\d+)?/g, m => ' '+numToWords(m)+' ');
    }

    // Accents transform the GA phoneme run. 'rp': non-rhotic (with linking-r),
    // ER to ERR, OW to OWR, and TRAP-BATH backing.
    // see docs/systems-procedural-audio.md#rp-grew-a-linking-r-and-a-goat
    const RP_BATH_FOLLOW = new Set(['F','TH','S','N','M','NG']);
    const VOWELS = new Set(['HA','HE','IY','IH','EH','AE','AA','AAR','LOTR','AER','UWR','AO','UH','UW','ER','ERR','AH','AX','EY','AY','OW','OY','AW','AWC','AYC','OWC','EYC','AEN','LOTN','AAN','AON','UWN','OWN','EYN','ERN','EHN','AYN','AWN']);

    // The next sound, skipping stress markers.
    const nextSound = (phon, k) => { while (isMark(phon[k])) k++; return phon[k]; };

    // 'can': rural Canadian, deliberately overdone (Letterkenny, Trailer Park Boys,
    // the Ottawa Valley). Rhotic and flapped like GA. On the phonemes:
    //   raising    AW, AY before a voiceless consonant in the same word: AWC, AYC
    //   GOAT/FACE  OW, EY held near-pure: OWC, EYC
    //   cot-caught AO merges into AA (not before R: "north" keeps its vowel)
    //   bag        AE before G or NG goes to EY ("bayg", "drayg")
    //   dese/dose  DH starting a word stops to D (Valley and Maritimes)
    //   g-dropping an unstressed word-final IH NG ends IH N ("fuckin")
    // Words and the "eh" tag are in CAN_LEX and canText.
    // see docs/systems-procedural-audio.md#rural-canadian-can
    const CAN_VOICELESS = new Set(['P','T','K','F','TH','S','SH','CH','HH']);
    function applyCanadian(phon){
      const out = [];
      for (let i = 0; i < phon.length; i++){
        const p = phon[i];
        let n = i+1; while (isMark(phon[n])) n++;
        const next = phon[n];
        if ((p === 'AW' || p === 'AY') && CAN_VOICELESS.has(next)) { out.push(p === 'AW' ? 'AWC' : 'AYC'); continue; }
        if (p === 'OW') { out.push('OWC'); continue; }
        if (p === 'EY') { out.push('EYC'); continue; }
        if (p === 'AO' && next !== 'R') { out.push('AA'); continue; }
        if (p === 'AE' && (next === 'G' || next === 'NG')) { out.push('EYC'); continue; }
        if (p === 'DH') {
          let b = out.length - 1; while (b >= 0 && isMark(out[b])) b--;
          if (b < 0 || isGap(out[b])) { out.push('D'); continue; }
        }
        if (p === 'NG' && phon[i-1] === 'IH' && !isMark(phon[i-2]) && (next === undefined || isGap(next))) { out.push('N'); continue; }
        out.push(p);
      }
      return out;
    }
    // Words the rules can't reach, said the way the shows say them.
    const CAN_LEX = {
      sorry:'S * OW R IY', sorries:'S * OW R IY Z', pasta:'P * AE S T AX', process:'P R * OW S EH S',
      project:'P R * OW JH EH K T', again:'AX G * EY N', against:'AX G * EY N S T', been:'B * IY N',
      roof:'R * UH F', garage:'G AX R * AA ZH', drama:'D R * AE M AX', mom:'M * AH M',
      yeah:'Y * AE', yes:'Y * AE S', eh:'* EY', toque:'T * UW K', buddy:'B * AH DX IY',
      anyways:'* EH N IY W EY Z', you:'Y AX', your:'Y ER', youre:'Y ER', "you're":'Y ER',
      just:'JH * IH S', because:'K * AH Z', cause:'K * AH Z', liquor:'L * IH K ER',
      ain:'* EY N', "ain't":'* EY N T', aint:'* EY N T', fuck:'F * AH K', fuckin:'F * AH K IH N',
      decent:'D * IY S AX N T', frig:'F R * IH G', friggin:'F R * IH G IH N', boys:'B * OY Z', pal:'P * AE L', bud:'B * AH D',
      // The joke itself: "aboot", "oot". Other raised words keep AWC.
      about:'AX B * UW T', out:'* UW T', house:'HH * AWC S', couch:'K * AWC CH',
    };
    // Text pass: question tags become "eh", and about half the flat statements grow
    // one. A line with no closing mark ends a statement too (scripts often leave it
    // off). Which ones is hashed off the sentence, so a line says it the same way
    // every time.
    // Rickyisms (Trailer Park Boys) when a line happens to use the real phrase, then
    // the grammar of every hick: "them boys", "ain't", "gonna", "was" for "were".
    const CAN_SWAPS = [
      [/\bworst case scenario\b/gi, 'worst case Ontario'],
      [/\bkill two birds with one stone\b/gi, 'get two birds stoned at once'],
      [/\bsupply and demand\b/gi, 'supply and command'],
      [/\bsurvival of the fittest\b/gi, 'survival of the fitness'],
      [/\bpast the point of no return\b/gi, 'past the point of no returns'],
      [/\bfor all intents and purposes\b/gi, 'for all intensive purposes'],
      [/\bwhat comes around goes around\b/gi, 'what comes around is all around'],
      [/\bgoing to\b/gi, 'gonna'], [/\bwant to\b/gi, 'wanna'], [/\bgot to\b/gi, 'gotta'],
      [/\b(?:isn'?t|aren'?t|am not)\b/gi, "ain't"],
      [/\bthose (?=\w)/gi, 'them '],
      [/\b(we|you|they) were\b/gi, '$1 was'],
      [/\bnothing\b/gi, 'nothin'], [/\bsomething\b/gi, 'somethin'],
    ];
    function canText(text){
      let t = String(text);
      for (const [re, to] of CAN_SWAPS) t = t.replace(re, to);
      // A third of the commas get a hesitation, hashed off what comes before.
      t = t.replace(/([^,]{6,}),\s+(?!uh\b)/gi, (m, s) => (hashName(s) % 3 === 0 ? s + ', uh, ' : m));
      t = t.replace(/,?\s*\b(?:right|you know|isn'?t it|don'?t you think|huh|yeah)\s*\?/gi, ', eh?');
      // At most one added "eh" per line, on about one statement in six, and none
      // if the line already has one.
      let added = /\beh\b/i.test(t);
      return t.replace(/([a-z][^.!?]{12,}?)(\.(?=\s|$)|\s*$)/gi, (m, s, end) => {
        if (added || hashName(s) % 6) return m;
        added = true;
        return s + ', eh' + (end.trim() ? '.' : '');
      });
    }

    // 'nw': North West English (Manchester, Lancashire), fitted to James's recording.
    // Non-rhotic with linking-r like RP, but no TRAP-BATH split and no flap. On the phonemes:
    //   STRUT      stressed AH is FOOT's UH ('love', 'blood', 'butter')
    //   TRAP/BATH  AE is AEN everywhere ('bath', 'path', 'last' keep the short /a/)
    //   LOT        AA is LOTN, and START (AA before R) is AAN
    //   CLOTH      AO before F, TH, S, G or NG is LOTN ('cough', 'cloth', 'long')
    //   THOUGHT    every other AO is AON ('talk', 'call', 'north')
    //   SQUARE     EH before a dropped R is EHN
    //   and GOOSE, GOAT, FACE, NURSE, PRICE, MOUTH swap for their NW vowels.
    //   lettER     unstressed ER is AX ('water'), only stressed ER is NURSE
    //   yod        Y after T, D, N before UW where it's spelt u, ew, eu (yodWord, on the lookup)
    //   -tle       T before a word-final AX L is TQ ('little', 'bottle')
    // see docs/systems-procedural-audio.md#north-west-english-nw
    const NW_SWAP = { UW:'UWN', OW:'OWN', EY:'EYN', ER:'ERN', AY:'AYN', AW:'AWN', AE:'AEN' };
    const NW_CLOTH = new Set(['F','TH','S','G','NG']);
    // Scales on a voice's lilt and decl and on the nuclear fall when it speaks 'nw'. Fitted 2026-12-08 on six VCTK
    // North West readers and James as a seventh (tools/voice-fit/ddsp/tune-groups.py): they read like VCTK's
    // Americans but fall less at the end. James alone rises higher and declines less; that's his, not the accent's.
    // speed and pause: his passage (Part 3), 58.0 s with 12.9 s of pauses, matched to a tenth of a second.
    const NW_TUNE = { lilt: 1.0, decl: 1.05, nucFall: 0.3, speed: 1.04, pause: 1.45 };
    // His long vowels and diphthongs run 1.36 and 1.41 times ORACLE's in 'Say ___ again.', his short ones 1.00
    // (James's Parts 1 and 2 against render-nw.mjs, measured alike by analyze.py, 2026-12-08). On `durs`, so a fitted
    // voice's own lengths still apply under it.
    const NW_LONG = { IY: 1.35, UWN: 1.35, ERN: 1.35, AON: 1.35, AAN: 1.35, EHN: 1.35, EYN: 1.4, AYN: 1.4, AWN: 1.4, OWN: 1.4, OY: 1.4 };
    // RP's tune against GA's, fitted on VCTK's thirteen Southern readers (tools/voice-fit/ddsp/tune-groups.py): higher
    // accent peaks and a smaller fall at the end than VCTK's Americans.
    const RP_TUNE = { lilt: 1.15, nucFall: 0.3 };
    const RP_L_CLEAR = 1.14;
    const isBritish = (accent) => accent === 'rp' || accent === 'nw';
    function applyNW(phon){
      const out = [];
      for (let i = 0; i < phon.length; i++){
        const p = phon[i];
        let n = i+1; while (isMark(phon[n])) n++;
        const next = phon[n];
        if (p === 'R'){
          if (next && VOWELS.has(next)) out.push('R');
          else if (phon[n] === '_' && VOWELS.has(nextSound(phon, n + 1))) out.push('R');
          continue;
        }
        // Unstressed ER is lettER's schwa, not NURSE: 'water', 'butter'
        if (p === 'ER' && !isMark(phon[i-1])){ out.push('AX'); continue; }
        // T before a word-final unstressed -le is a glottal stop: 'little', 'bottle'
        if (p === 'T' && out.length && VOWELS.has(out[out.length - 1]) && phon[n] === 'AX' && phon[n+1] === 'L' && (phon[n+2] === undefined || isGap(phon[n+2]))){ out.push('TQ'); continue; }
        if (p === 'AH'){ out.push('UH'); continue; }
        if (p === 'AA'){ out.push(next === 'R' ? 'AAN' : 'LOTN'); continue; }
        if (p === 'AO'){ out.push(NW_CLOTH.has(next) ? 'LOTN' : 'AON'); continue; }
        if (p === 'EH' && next === 'R' && !VOWELS.has(nextSound(phon, n + 1))){ out.push('EHN'); continue; }
        out.push(NW_SWAP[p] || p);
      }
      return out;
    }

    function applyAccent(phon, accent){
      if (accent === 'can') return applyCanadian(phon);
      if (accent === 'nw') return applyNW(phon);
      if (accent !== 'rp') return phon;
      const out = [];
      for (let i = 0; i < phon.length; i++){
        const p = phon[i];
        // ⚠ Skip markers, or /r/ before a stressed vowel vanishes.
        let n = i+1; while (isMark(phon[n])) n++;
        const next = phon[n];
        if (p === 'R'){
          if (next && VOWELS.has(next)) out.push('R');   // prevocalic /r/ survives
          // Linking-r across a WORD GAP only (not isGap: a pause breaks the link).
          // Never intrusive-r: it only keeps an /r/ already there.
          else if (phon[n] === '_' && VOWELS.has(nextSound(phon, n + 1))) out.push('R');
          continue;
        }
        // only a stressed ER is NURSE; unstressed is lettER's schwa ('water', 'butter')
        if (p === 'ER'){ out.push(isMark(phon[i-1]) ? 'ERR' : 'AX'); continue; }
        if (p === 'OW'){ out.push('OWR'); continue; }
        if (p === 'UW'){ out.push('UWR'); continue; }
        // LOT, and CLOTH ('cough', 'long'), are rounded /ɒ/
        if (p === 'AA' && next !== 'R'){ out.push('LOTR'); continue; }
        if (p === 'AO' && NW_CLOTH.has(next)){ out.push('LOTR'); continue; }
        // START ('arms', 'car'): AA before an R is RP's long /ɑː/, whether the R goes or links
        if (p === 'AA' && next === 'R'){ out.push('AAR'); continue; }
        if (p === 'AE'){
          let j = i+1; while (isGap(phon[j]) || isMark(phon[j])) j++;
          if (RP_BATH_FOLLOW.has(phon[j])) { out.push('AAR'); continue; }
          out.push('AER'); continue;
        }
        out.push(p);
      }
      return out;
    }

    // Lexical stress: the dictionary's, or guessed from spelling below. '*' goes
    // before the stressed vowel (no PH entry, so only lookaheads must skip it).
    // FUNC words are left unmarked and reduce. ⚠ Only words that really lose
    // their accent: not negation, locatives, wh-words, demonstratives or particles.
    const FUNC = new Set(('a an the of to in at by for from with as and or but nor if than that ' +
      'is am are was were be been being do does did have has had will would shall should may might must can could ' +
      'he she it we they you i me him her us them his its their our your my some any').split(' '));
    // Suffixes fixing stress, counted in syllables from the END.
    const STRESS_SUFFIX = [
      // -cia/-tia/-cious come out of g2p as /ʃə/, so the stress is the vowel before.
      [/(sc|c|t)i(as?|ous)$/, 2],
      [/(ation|ition|ution)s?$/, 2], [/(tion|sion|cion)s?$/, 2], [/(ity|ety|ify|ise|ize)s?$/, 3],
      [/(ical|ically)$/, 3], [/(ic|ics)$/, 2], [/(ious|eous|uous)$/, 3], [/(ial|ian|iance|ience|ient)s?$/, 3],
      [/(ee|eer|ese|esque|ette)s?$/, 1],
      // Latin and Greek endings on an /i/: the stress is the syllable before it
      // ("aurelia", "proscenium", "cassius").
      [/[^aeiou]i(as?|us|um|os?)$/, 3],
    ];
    // Unstressed prefixes: the strong syllable is the one after them.
    const WEAK_PREFIX = /^(un|re|de|be|a|con|com|ex|in|im|dis|pre|pro|per|sub|ob|ad|en|em|for)(?=[a-z]{3})/;

    // Live tunables for the Voice Lab tab, read at speak() time.
    const TUNING = {
      rate:        0.85,   // rhythm compensation — LOWER IS SLOWER. Broadcast's nodeHoldMs is fitted to this.
      breath:      1.0,    // scales per-voice breath noise (the only noise that runs continuously)
      sibilance:   1.0,    // scales S Z SH ZH CH JH
      friction:    1.0,    // scales F V TH DH
      aspiration:  1.0,    // scales stop bursts, aspiration and /h/
      presenceDb:  4,      // the 3kHz intelligibility peak
      tiltPlain:   4600,   // source brightness, unstressed …
      tiltStress:  6400,   // … stressed …
      tiltEmph:    8200,   // … and emphatic (shouting is BRIGHT — the folds slam)
      emphasis:    1.0,    // scales how far emphasis moves pitch/length/gain over plain stress
      creak:       1.0,    // phrase-final vocal fry; 0 disables
      loudFall:    1.0,    // scales the sentence's fall in loudness and the post-nuclear drop (LOUD); 0 is level
      vvCoart:     1.0,    // an unstressed vowel leaning toward the next stressed one across a consonant; 0 is off
      termK:       1,      // a statement's last target, scaled (the fall it ends on); a voice's `termK` wins
      microPost:   1.0,    // the onset bump after an obstruent laid on the worklet's pitch track after its smoothing, in microVl/microVd; 0 is the old bump inside the smoothing
      microVl:     1.4,    // semitones a vowel starts over its target after a voiceless consonant: 1.4 measured 0.42 to David's 0.75 through the tracker (Hombert 1978 has 1 to 2)
      microVd:     0.7,    // ... after a voiced obstruent: 0.33 to his 0.38 (his rose too, where Hombert's lowered)
      microTau:    0.04,   // s, how fast the bump falls back to the target
      wordUnst:    3.5,    // dB of a voice's unaccDb an unstressed vowel inside a stressed word is spared (inWordUnstressed), so the small words carry the contrast; 0 is off
      wordPeak:    1.3,    // the syllable after a stress in its word takes this share of the accent's rise: over 1 is the peak arriving late (David's stressed vowel 0.23 semitones over the rest of its word, the voice's 1.57; 1.3 gives 0.39)
      closeK:      1.0,    // a voiceless stop's closure, as a multiple of its 0.6 share of the stop; a voice's own wins (V.closeK)
      dhVoice:     0.32,   // a lenited /ð/'s voicing (the tract open, half its hiss)
      jhVoice:     4.2,    // the voicing under a /dʒ/'s hiss between voiced sounds, as a multiple of VFRIC: 4.2 broke 25% of them to David's 29% (it was all); 1 is the old
      vbar:        3.0,    // a voiced stop's voice bar between voiced sounds, as a multiple of VBAR: 3 put David's 6 ms of dip at 5 (it was 23); 1 is the old bar
      listFlat:    1.0,    // a list item is a level plateau (nucKind 'list') and the list rule counts content words after 'and'; 0 is the old rising continuation
      listPeak:    0.3,    // a list item's accent, as a share of a prenuclear peak (David's items sat within half a semitone of his median)
      contrast:    1.0,    // the accent after a contrast word ('not', 'but', 'only') is L+H*, a scoop; 0 leaves it to accKind
      onsetLead:   1.0,    // each syllable's pitch target is approached from its onset consonant (up to 80 ms before the vowel), not its vowel; 0 is at the vowel
      nucLead:     0.05,   // a falling nucleus's approach starts this long (s) before its vowel (0 at its vowel): David's statement-final vowel started high, the voice's rose into its fall
      qRise:       1.0,    // a yes/no question's nucleus as a rising accent, in lilt; 0 is the old low accent (qLow)
      qLow:        0.5,    // how deep a yes/no question's low accent (L*) goes before the rise; 1 was the depth before 2026-11-28
      contHold:    1.0,    // a comma's nucleus holds up instead of half-falling (pitchAt); 0 is the old half-fall
      hardOnset:   1.0,    // the glottal catch on a vowel-initial word (see hardOnset); 0 fades every vowel in
      hardSchwa:   0,      // that catch on the article "a" (a lone unstressed schwa) as a share of hardOnset; at 1 the catch and its creak ate a 45 ms "a" and Whisper dropped it at 29% of line starts
      resyl:       0,      // the word gap between a consonant and a vowel-initial word, as a share of its length; at 1 "in a" held its /n/ through the gap and was heard as "in the"
      finalAsp:    0.4,    // a stop's aspiration when no vowel follows (word-final, before a consonant or a pause), as a multiple; a long bright breath there reads as /t/ (with vcTrans, NIGEL's Whisper word error 20.2% to 18.7%, 2026-12-06)
      burstVel:    2.5,    // a velar burst's level, as a multiple of its bg: at 1 a /k/ sat 26 dB under its vowel and read as /t/ (with burstLab and velBd, NIGEL's Whisper word error 18.7% to 15.5%, 2026-12-06)
      burstLab:    1.5,    // a labial burst's level, likewise
      velQ:        1,      // a velar burst's band Q, as a multiple of its bq
      shLevel:     1.8,    // /ʃ ʒ/ noise, as a multiple of its ng: /ʃ/ is the loudest fricative, and at 1 it sat level with /s/ (with zVoice, hLevel and dhHiss, Whisper on ten fricative lines: NIGEL 47% to 38%, Vox Rime 59% to 50%, 2026-12-06)
      zVoice:      2,      // the voice under /z v ʒ/ (not a run-on /v ð/), as a multiple of VFRIC
      hLevel:      1.8,    // /h/'s breath, as a multiple of ASP_H
      dhHiss:      2,      // a run-on /ð/'s hiss, as a multiple
      velBd:       1.4,    // a velar burst's length, as a multiple of its bd
      vcTrans:     0.6,    // a vowel before a stop glides toward the stop's locus over its last 50 ms, while still voiced (the VC transition, the main cue to a final stop's place); 0 moved the formants only after the voice was cut
      nasalMurmur: 0.85,   // how far /m n ŋ/ close toward the F1-only murmur (the worklet's closure). At 0 F2 and up rang like an /l/: a phone recogniser heard "now" as "lau" (2 of 39 clips with an n, 33 at 0.8), and Whisper's word error on NIGEL fell from 32% to 20% at 0.85 (2026-12-06)
      rhoticF3:    1.0,    // r-colour: F3 under 2.1 kHz rings narrower, and the formant controller leaves /ɝ/ and /r/'s F3 alone; 0 is off
      pitchFlow:   80,     // pitch with momentum (flowPitch, qTA), per second: higher follows the targets tighter; 0 is the plain approach. Worklet only. Every voice since 2026-11-28; fitted on David
      finalU:      1.5,    // an unstressed, unreduced last vowel's own phrase-final lengthening (segmentDuration), as `final` is 1 for Klatt's; a voice's `finalU` wins
      edgeDevoice: 1,      // voiced sounds devoice at their edges: /v ð z ʒ/ after a voiceless sound or a pause and before a pause, /l r w j m n/ after a voiceless consonant in their word, /b d g/ before a voiceless sound; 0 is off
      vlLead:      0.02,   // s: the voicing starts to go this long before a voiceless obstruent that follows a vowel or sonorant (vlOff); 0 is at its start
      durVary:     1,      // how far each sound strays from its rule length, by phrase, word and syllable (durVaryShape); 1 is David's spread, 0 none; a voice's `durVary` wins
      wordClass:   1.5,    // a content word's vowels lengthened and a function word's shortened (segmentDuration); a voice's `wordClass` wins; 0 is off. Every voice since 2026-12-18; fitted on David
      polyStress:  0.3,    // a primary-stressed vowel's extra shortening per further syllable in its word (segmentDuration); a voice's `polyStress` wins; 0 is off
      secondary:   1.0,    // the lexicon's secondary stress ('~'): full length, a little louder and pressed, no accent; 0 drops it as before
      attack:      1.0,    // a vowel after a released stop comes in at 4 ms, not 12; 0 is the old ramp
      lenite:      1.0,    // running-speech voicing: /h/ breathy-voiced and /ð/ mostly voice between voiced sounds, the flap a tap not a closure; 0 is each sound as said alone
      juncture:    1.0,    // a word that ends on an obstruent holds its own sound through the word gap (a fricative its hiss, a stop its silence); 0 is the old 0.45 of voice there, which said "stuffed chair" as "stuff-uh chair" and "days a" as "days the"
      // Intonation and rhythm against VCTK's North American readers (oracle-teacher.md, "Intonation
      // and rhythm"). glide, downstep, nucFall and stressLen at 1, declFront and preHead at 0, give the
      // rules as they were before 2026-11-24.
      glide:       0.7,    // how slowly pitch moves to each target (accent rises, the nuclear fall). 1.5 against VCTK before pitchFlow; with the momentum on top that was slow twice over, accents never reached their targets and the downstep vanished. 0.7 put David's frame-to-frame movement on (0.128 to his 0.129)
      declFront:   1,      // 0 declines evenly over a phrase; 1 front-loads it (most of the fall in the first third, as read speech does)
      downstep:    0.6,    // scales how far each accent steps down from the one before
      preHead:     0.5,      // lifts the unstressed syllables before a phrase's first accent, in units of lilt
      nucFall:     0.35,   // scales the nuclear fall (H* L) at a phrase end and how low what follows it sits
      stressLen:   1.8,    // scales the length contrast between stressed and unstressed vowels
      relax:       1.0,    // graph only: darker, breathier, softer toward each phrase end; 0 disables
      smack:       1.0,    // chance of a lip smack before a line that starts from quiet (1 is about a third); 0 disables
      formantNet:  1,      // the formant controller (oracle-formant.json); 0 speaks the rules alone
      sourceNet:   1,      // the source controller (oracle-source.json)
      consonantNet: 1,     // the consonant controller (oracle-consonant.json)
      inhale:      0.35,   // the quiet breath in at a sentence or paragraph break mid-passage; 0 disables.
                           // At 1.0 it peaked 21-25 dB under the vowels on dead silence and stood out;
                           // a recorded breath sits on room noise about 31 dB under (2026-11-24)
      finalTaper:  0.6,    // level and release of word-final noise (else a sigh after every word); 1 is off
      baseVowels:  1.0,    // scales every voice's mix of BASE_VOWELS into PH; 0 is PH alone
      undershoot:  0.2,    // EXPLICIT coarticulation only — see the note in the loop
      visc:        1.0,    // how far a short vowel drifts across its length (PH `vs`); 0 holds it steady
      locusEq:     1.0,    // 1 bends each consonant's locus with its vowel (LOCUS_EQ); 0 is the fixed locus
      minDur:      1.0,    // 1 shortens only the part of a sound above its minimum (Klatt 1979); 0 is plain products
      lineGapMs:   180,    // breath between chained lines (tv.js reads this)
      learned:     1,      // SIBYL's delivery learned from people (sibyl/tune.js); 0 is ORACLE's timing and tune, for comparing
      learnedMax:  2,      // over this much `excite`, or `sell`, a line is ORACLE's to deliver after all; 2 is never, 0.15 was every big call
      build:       3,      // how far a sentence with an action word in it climbs in a full call, semitones, on the learned delivery (5 in every sentence was sing-song)
      swell:       3,      // and how much louder it gets by the end, dB, over what the voice does by itself
      punch:       4,      // how much louder the words a full call leans on are, dB: emphasis is volume before it's length
      learnedHold: 1,      // how much of ORACLE's held, climbing key vowel a sold line keeps on the learned delivery
      excitement:  1.0,    // scales every line's delivery (opt.excite, see deliveryFor); 0 reads it all flat
      vary:        1.0,    // scales a performing voice's line-to-line variety (opt.vary, see performLine); 0 is off
      compRatio:   3,      // the voice's compressor (1 is off)
    };

    // Consonant levels against a stressed vowel, fitted to real speech (burst
    // and /s/ ~10 dB under, /h/ and aspiration ~20). Glottal noise runs through
    // the tract; constriction noise through its own band.
    const ASP_H = 0.08;         // /h/, through the tract
    const ASP_STOP = 0.075;     // the voice-onset breath after /p t k/
    const BURST = 0.13;         // a stop's release, scaled per phoneme by `bg`
    const VBAR = 0.035;         // voicing through a closed tract (/b d g/, an affricate's /dʒ/)
    const VFRIC = 0.07;         // voicing under /v ð z ʒ/
    const MURMUR_KEEP = 0.05;   // what's left of F2 and up when the mouth is shut

    // The frication noise's flat path (a phoneme's `fl`): a high-pass, so "flat" has no
    // rumble under it. ⚠ The same corner and Q (linear) are in oracle-worklet.js.
    const FRIC_FLAT_HZ = 2500, FRIC_FLAT_Q = 0.7;
    // [band, flat] gains for a frication band at f/q with share `fl` flat, scaled so the
    // mix is as loud on pink noise as the band alone was (every `ng` was set by ear
    // against the band). Worked out from the filters' responses, with the 9 kHz lowpass.
    const _fricMix = new Map();
    function fricMix(f, q, fl, sr) {
      if (!(fl > 0)) return [1, 0];
      const key = `${Math.round(f)}|${q}|${fl}|${sr}`;
      const hit = _fricMix.get(key); if (hit) return hit;
      // an RBJ biquad's complex response at w
      const biq = (type, fc, Q, w) => {
        const w0 = 2 * Math.PI * fc / sr, al = Math.sin(w0) / (2 * Q), cw = Math.cos(w0);
        const b = type === 'bp' ? [al, 0, -al] : type === 'hp' ? [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2] : [(1 - cw) / 2, 1 - cw, (1 - cw) / 2];
        const a = [1 + al, -2 * cw, 1 - al];
        const ev = (k) => [k[0] + k[1] * Math.cos(w) + k[2] * Math.cos(2 * w), -(k[1] * Math.sin(w) + k[2] * Math.sin(2 * w))];
        const [nr, ni] = ev(b), [dr, di] = ev(a), dd = dr * dr + di * di;
        return [(nr * dr + ni * di) / dd, (ni * dr - nr * di) / dd];
      };
      const mul = (x, y) => [x[0] * y[0] - x[1] * y[1], x[0] * y[1] + x[1] * y[0]];
      // pink noise has equal power per octave, so log-spaced points weigh alike
      const pts = [];
      for (let i = 0; i < 96; i++) {
        const fr = 100 * Math.pow(9000 / 100, i / 95), w = 2 * Math.PI * fr / sr;
        const bp = biq('bp', f, q, w), lp = biq('lp', 9000, 0.7, w);
        pts.push({ band: mul(bp, bp), flat: biq('hp', FRIC_FLAT_HZ, FRIC_FLAT_Q, w), lp2: lp[0] * lp[0] + lp[1] * lp[1] });
      }
      const power = (wb, wf) => pts.reduce((s, p) => {
        const re = wb * p.band[0] + wf * p.flat[0], im = wb * p.band[1] + wf * p.flat[1];
        return s + (re * re + im * im) * p.lp2;
      }, 0);
      const pb = power(1, 0), pf = power(0, 1);
      const wb = 1 - fl, wf = fl * Math.sqrt(pb / pf);
      const g = Math.sqrt(pb / power(wb, wf));
      const out = [wb * g, wf * g];
      _fricMix.set(key, out);
      return out;
    }
    const BREATH_K = ASP_H / 0.11;   // voices' `breath` was tuned against an /h/ of 0.11
    const SMACK = 0.12;          // a lip smack's tick, on the frication bus
    const ASP_BREATH_IN = 0.035; // the breath before a big call
    const BREATH_GAP = 3.5;      // seconds of speech between breaths in, at the least
    const AFFRICATE_CLOSURE = 0.05;  // s; the stop half of /tʃ dʒ/
    // Drawn-out sounds (s): V0 plus V per extra letter; the C pair for consonants.
    const LONG_V0 = 0.14, LONG_V = 0.16, LONG_V_MAX = 2.6;
    const LONG_C0 = 0.10, LONG_C = 0.11, LONG_C_MAX = 1.2;
    const HIT_S = 0.2;               // s; the least a full call gives the vowel of a word it hits ("he SHOOTS", "WHAT a game")
    const HELD_S = 0.24, HELD_MAX = 0.3;     // s; and the least and most it gives the one it lands on. Hardly anybody holds one longer, and the network growls if it does
    const VIBRATO = 0.02;            // depth (fraction of F0) a held, sold vowel wavers by

    // `opt.excite`: -1 grave, 0 plain, 1 a goal call. Every factor is exactly 1
    // (or 0) at 0. see docs/systems-procedural-audio.md#selling-a-line-excite
    function deliveryFor(x) {
      const e = Math.max(0, x), g = Math.max(0, -x);
      return {
        e, g,
        pitch:  2 ** ((9 * e - 3 * g) / 12),   // register: up to 9 semitones up, 3 down
        range:  1 + 1.0 * e - 0.4 * g,          // how far the accents move (scales lilt)
        decl:   1 - 0.55 * e + 0.25 * g,        // excited speech holds its height
        rate:   1 - 0.12 * g,                   // a call isn't said any quicker than plain speech, or "in the net" is one blurred word
        pause:  1 - 0.35 * e + 0.3 * g,         // phrase pauses, not word junctures
        hold:   1 + 1.2 * e,                    // the nucleus vowel, stretched
        bright: 1 + 0.45 * e - 0.15 * g,        // the tilt filter's cutoffs
        loud:   1 + 0.25 * e - 0.12 * g,        // stressed vowels; unstressed get half of it
        oq:     -0.16 * e + 0.06 * g,           // pressed folds when excited, breathy when grave
        breath: 0.006 * e + 0.008 * g,
        creak:  Math.max(0, 1 - 1.4 * e) * (1 + 0.6 * g),
        f1:     1 + 0.06 * e,                   // a louder voice opens the jaw
        jitter: 1 + 0.5 * e,                    // and strains it
        longK:  1 + 0.25 * e,                   // a drawn-out sound, held a little longer when sold
        // Factors on the neutral intonation (TUNING.glide * D.glide ... stressLen, the voice's final), which a
        // mood bends per line through opt.delivery (client/shared/delivery.js). 1 is the neutral reading.
        glide: 1, declFront: 1, downstep: 1, preHead: 1, nucFall: 1, stressLen: 1, finalK: 1,
      };
    }

    // Marks in the phoneme run (no PH entry; only lookaheads must skip them):
    //   '*' stress, '!' emphasis, both right before the vowel
    //   '^' the held nucleus of a sold line, between mark and vowel (speak() only)
    //   '~n' a drawn-out sound, written n times
    //   '+' the light nucleus, right BEFORE the word's stress mark
    // '_M' is a minor break nobody typed.
    const isLong = p => typeof p === 'string' && p.charCodeAt(0) === 126;   // '~'
    const isDrawn = p => isLong(p) && p.length > 1;                         // "~3": a drawn-out sound, and not the "~" of a secondary stress
    //   '>' right before the stress mark of an action word in a sold line, until soldNucleus reads it
    //   '=' a filler word starts: quick and flat up to the next juncture (quickShape)
    // '~' is the lexicon's secondary stress ("CONverSAtion"): longer and a little pressed,
    // never accented. Every rule that reads stress reads '*' and '!' by name, so '~' passes
    // them by as a plain mark.
    const isMark = p => p === '*' || p === '!' || p === '^' || p === '+' || p === '=' || p === '~' || p === '%' || p === '>' || isLong(p);
    const PRONOUN = new Set('it me him her us them you this that one'.split(' '));
    const FILLER_ONE = new Set('uh um er erm hmm mm'.split(' '));
    const FILLER_TWO = new Set(['you know', 'i mean', 'i guess', 'you see']);
    // What a caller hits hardest wherever it falls, "he SHOOTS, he SCORES" (David, 2026-12-29). Only in a line sold as a call.
    const ACTION = new Set(('shoots shot scores scored fires fired rips ripped blasts blasted slams slammed smashes smashed crushes crushed hits hammers ' +
      'hammered launches launched swings strikes steals stole dives saves saved stops stopped wins won breaks crashes crashed explodes lands oh wow').split(' '));
    // When a thing happens isn't the news of it: at the end of a phrase these give their accent to the word before, "what
    // a SHOW we have tonight", "it's RAINing again" (David, 2026-12-29).
    const WHEN = new Set(['tonight', 'today', 'tomorrow', 'yesterday', 'again', 'anymore']);
    // "WHAT a game!" leans on "what", because the game is what everybody's already at. "What a SAVE!" is news (David, 2026-12-29).
    const OCCASION = new Set('game match night day evening morning season week year finish crowd'.split(' '));
    // Who a call is said to, after a comma, isn't what it's about: "you won't believe this, folks, but we have a WINNER!"
    const ADDRESS = new Set("folks people everybody everyone ladies and gentlemen sir ma'am pal buddy partner friend friends my kids coldwater".split(' '));
    let _sold = false;       // set round textToPhonemes, as _lex is
    const HEDGE_NOT = new Set('what which that this a the some any no every one'.split(' '));

    // Diphthongs, IY and UW keep their colour unstressed, so they're absent.
    const CENTRALISES = new Set(['IH','EH','AE','AA','AO','UH','AH']);

    // Weak forms. ⚠ IH and IY must NOT map to schwa ("is", "he" mumble); UW goes to UH.
    const WEAK = { UW:'UH', EH:'AX', AE:'AX', AA:'AX', AO:'AX', AH:'AX', UH:'AX' };

    // CMUdict stresses function words (citation form); in a phrase they lose it.
    function deaccent(ph){
      return ph.filter(p => !isMark(p)).map(p => WEAK[p] || p);
    }

    function guessStress(ph, word){
      const vi = []; for (let i = 0; i < ph.length; i++) if (VOWELS.has(ph[i])) vi.push(i);
      if (!vi.length) return ph;
      let k = 0;                                           // which vowel takes the stress
      if (vi.length > 1) {
        let hit = -1;
        for (const [re, back] of STRESS_SUFFIX) if (re.test(word)) { hit = vi.length - back; break; }
        if (hit >= 0) k = Math.max(0, hit);
        else if (WEAK_PREFIX.test(word)) k = 1;
        // A schwa is never stressed: the letter-to-sound trees already reduced it, so the
        // stress goes to the nearest full vowel, the one after first ("zeLINsky").
        if (ph[vi[k]] === 'AX') {
          const after = vi.findIndex((v, j) => j > k && ph[v] !== 'AX');
          const before = vi.findLastIndex((v, j) => j < k && ph[v] !== 'AX');
          if (after >= 0) k = after; else if (before >= 0) k = before;
        }
      }
      // The unpicked vowels centralise, as the dictionary path does.
      const out = ph.map((p, i) => (i !== vi[k] && CENTRALISES.has(p) && vi.length > 1) ? 'AX' : p);
      out.splice(vi[k], 0, '*');
      return out;
    }

    const STRONG_EDGE = { to: 'T * UW', of: '* AH V', and: '* AE N D', the: 'DH * AH' };
    // `edge`: last word before a pause. Nothing reduces at a phrase edge.
    function stressWord(ph, word, edge){
      // ⚠ Monosyllables only: deaccenting flattens every vowel ("into" to "uhn-tuh").
      const syl = ph.filter(p => VOWELS.has(p)).length;
      if (FUNC.has(word) && !edge && syl <= 1) return deaccent(ph);
      // At a phrase edge a function word takes its strong form, which the lexicon gives some
      // of them reduced: "if you need me to" ends on "too", not "tah"
      if (edge && STRONG_EDGE[word]) return STRONG_EDGE[word].split(' ');
      if (ph.includes('*')) return ph;                     // the dictionary knew
      return guessStress(ph, word);
    }

    // An ALL-CAPS word is emphasis, unless the whole line is caps (a shout or an
    // ident). One classifier for textToPhonemes and speak(), so they agree.
    const lineCaps = (text) => {
      const letters = String(text).replace(/[^A-Za-z]/g, '');
      const allCaps = letters.length > 0 &&
        (letters.replace(/[^A-Z]/g, '').length / letters.length) > 0.6;
      const shout = allCaps && letters.length <= 20;   // an exclamation, not a banner
      return { shout, shouty: allCaps && !shout };
    };

    const isEmphatic = (tok) => {
      const letters = tok.replace(/[^A-Za-z]/g, '');
      return letters.length >= 2 && letters === letters.toUpperCase();
    };
    // ...but "TV", "ATM", "FM", "UV" are names said as letters, not shouted words: five
    // letters or fewer and either no vowel letter or a syllable for every letter. As
    // emphasis each was shouted on its first letter ("T! v"), where English stresses
    // the last ("tee-VEE"). "NO", "STOP", "AGAIN" have fewer syllables than letters.
    const isInitialism = (tok, ph) => {
      const L = tok.replace(/[^A-Za-z]/g, '');
      if (L.length < 2 || L.length > 5 || L !== L.toUpperCase()) return false;
      return !/[AEIOU]/.test(L) || ph.filter(p => VOWELS.has(p)).length === L.length;
    };

    // Connected-speech transforms over the finished run; junctures are transparent.
    const VELAR = new Set(['K','G']), LABIAL = new Set(['P','B','M']);
    const VOICELESS_OBS = new Set(['P','T','K','F','TH','S','SH','CH','HH']);

    // Per index: the consonants of a word ahead of a rounded vowel or /w/ ("soup",
    // "stew", "swim"). An unrounded vowel or a word gap stops it.
    const ROUNDED = new Set(['UW', 'UH', 'OW', 'AO', 'OY', 'OWR', 'AWC', 'OWC', 'W', 'LOTN', 'LOTR', 'UWR', 'AON', 'UWN', 'OWN']);
    // Per vowel index: how far an unaccented vowel sags between the accents either side of
    // it in its phrase (Pierrehumbert 1981). One syllable between two peaks bridges them
    // (0, the pitch stays up: the "hat"); four or more dip all the way (1). A vowel with
    // no accent on one side, or an accented one, is 1: the old drop. Never into the
    // nucleus ('+'): it has to climb out of a valley, or it stops standing out.
    function sagShape(phon) {
      const out = new Array(phon.length).fill(1);
      let vs = [];   // [index, accented] for the phrase so far
      const flush = () => {
        for (let k = 0; k < vs.length; k++) {
          if (vs[k][1]) continue;
          let a = k - 1; while (a >= 0 && !vs[a][1]) a--;
          let b = k + 1; while (b < vs.length && !vs[b][1]) b++;
          if (a >= 0 && b < vs.length && !vs[b][2]) out[vs[k][0]] = Math.max(0, Math.min(1, (b - a - 2) / 3));
        }
        vs = [];
      };
      let acc = false, nuc = false;
      for (let i = 0; i < phon.length; i++) {
        const c = phon[i];
        if (c === '*' || c === '!') { acc = true; continue; }
        if (c === '+') { nuc = true; continue; }
        if (isMark(c)) continue;
        if (isBreak(c)) { flush(); acc = nuc = false; continue; }
        if (VOWELS.has(c)) { vs.push([i, acc, nuc && acc]); if (acc) nuc = false; acc = false; }
      }
      flush();
      return out;
    }
    function roundAhead(phon) {
      const out = new Array(phon.length).fill(false);
      let carry = false;
      for (let i = phon.length - 1; i >= 0; i--) {
        const c = phon[i];
        if (isMark(c)) continue;
        if (ROUNDED.has(c)) { carry = true; if (c === 'W') out[i] = true; continue; }
        if (VOWELS.has(c) || isGap(c)) { carry = false; continue; }
        out[i] = carry;
      }
      return out;
    }

    // Nasal place assimilation, across junctures but not breaks ("in case" /ŋ/).
    function applyAssimilation(phon){
      const out = phon.slice();
      for (let i = 0; i < out.length; i++) {
        if (out[i] !== 'N') continue;
        let j = i + 1; while (out[j] === '_' || isMark(out[j])) j++;
        if (VELAR.has(out[j])) out[i] = 'NG';
        else if (LABIAL.has(out[j])) out[i] = 'M';
      }
      // ... and word-final unstressed /d/ (Cruttenden): "good boy" /ɡʊb bɔɪ/, "good girl" /ɡʊɡ ɡɝl/.
      // Across a word gap only, so "bedbug" stays as written. /t/ needs no rule: before a
      // consonant it's already held on a glottal catch (glottalT), which is what hides it.
      for (let i = 0; i < out.length; i++) {
        if (out[i] !== 'D') continue;
        // after a consonant it's elideTD's to drop or keep ("old man", the "and")
        const a = skipBefore(out, i); if (a < 0 || !VOWELS.has(out[a])) continue;
        // unstressed syllables only ("could be", "hundred credits"): a stressed one keeps its
        // /d/, or "I read books" loses the word
        if (out[a - 1] === '*' || out[a - 1] === '!') continue;
        const b = nextWordStart(out, i); if (b < 0) continue;
        if (out[b] === 'G' || out[b] === 'K') out[i] = 'G';
        else if (out[b] === 'B' || out[b] === 'P' || out[b] === 'M') out[i] = 'B';
      }
      return glottalT(elideTD(coalesceYou(out)));
    }

    // Word-final /t/ after a vowel or sonorant, before a word starting with a
    // consonant, is held on a glottal catch: "that man", "can't go", "felt bad".
    // Never before /h/, /j/ or a vowel, and never before a break.
    const TQ_AFTER = new Set(['N', 'L', 'R']);
    function glottalT(ph) {
      const out = ph.slice();
      for (let i = 0; i < out.length; i++) {
        if (out[i] !== 'T') continue;
        const a = skipBefore(out, i); if (a < 0 || !(VOWELS.has(out[a]) || TQ_AFTER.has(out[a]))) continue;
        const b = nextWordStart(out, i); if (b < 0) continue;
        const nb = PH[out[b]];
        if (!nb || nb.t === 'P' || nb.t === 'V' || out[b] === 'HH' || out[b] === 'Y') continue;
        out[i] = 'TQ';
      }
      return out;
    }

    // Is the sound at i inside a voiced run: the last sound before it voiced (a vowel, nasal,
    // liquid or glide, or a voiced obstruent), with word gaps but no written break between?
    // `prev` is the scheduler's prevP, which crosses word gaps.
    function voicedRun(ph, i, prev) {
      if (!prev) return false;
      let j = i - 1; while (j >= 0 && (isMark(ph[j]) || ph[j] === '_')) j--;
      if (j < 0 || isBreak(ph[j])) return false;
      return prev.t === 'V' || prev.t === 'N' || prev.t === 'L' || (prev.vd || 0) >= 0.5;
    }
    // Per phone: 1 for an unstressed vowel in a word that has a stress (the 'a-' of 'about'),
    // 2 if a stressed vowel came before it in that word (the '-den' of 'garden'); 0 otherwise
    // (a small word, or a stressed vowel). Words end at a juncture or a break.
    function inWordUnstressed(ph) {
      const out = new Array(ph.length).fill(0);
      let a = 0;
      const close = (b) => {
        if (!ph.slice(a, b).some(c => c === '*' || c === '!' || c === '~')) return;
        let seen = false, mark = false;
        for (let k = a; k < b; k++) {
          const c = ph[k];
          if (c === '*' || c === '!' || c === '~') { mark = true; continue; }
          if (!VOWELS.has(c)) continue;
          if (mark) { seen = true; mark = false; continue; }
          out[k] = seen ? 2 : 1;
        }
      };
      for (let i = 0; i <= ph.length; i++) if (i === ph.length || ph[i] === '_' || isBreak(ph[i])) { close(i); a = i + 1; }
      return out;
    }
    // Across a word gap, never a break. Skips stress marks both ways.
    const skipAfter = (ph, i) => { let j = i + 1; while (isMark(ph[j])) j++; return j; };
    const skipBefore = (ph, i) => { let j = i - 1; while (j >= 0 && isMark(ph[j])) j--; return j; };
    const nextWordStart = (ph, i) => { const g = skipAfter(ph, i); return ph[g] === '_' ? skipAfter(ph, g) : -1; };

    // Yod coalescence before "you/your": "did you" /dʒ/, "got you" /tʃ/, "miss you" /ʃ/.
    const COALESCE = { T: 'CH', D: 'JH', S: 'SH', Z: 'ZH' };
    const YOU_VOWEL = new Set(['UW', 'UH', 'AO', 'ER', 'AX']);
    function coalesceYou(ph) {
      const out = ph.slice();
      for (let i = 0; i < out.length; i++) {
        if (!COALESCE[out[i]]) continue;
        const y = nextWordStart(out, i); if (y < 0 || out[y] !== 'Y') continue;
        if (!YOU_VOWEL.has(out[skipAfter(out, y)])) continue;
        // the word after must be short: you, your, you're, yourself
        let n = 0; for (let k = y; k < out.length && out[k] !== '_' && !isBreak(out[k]); k++) if (VOWELS.has(out[k])) n++;
        if (n > 2) continue;
        // one word now: the gap goes with the /j/
        out[i] = COALESCE[out[i]]; const g = skipAfter(out, i); out.splice(g, y - g + 1);
      }
      return out;
    }

    // /t d/ dropped between consonants across a word gap: "last night", "next day",
    // "old man". Only after a consonant of the same voicing, and never before /h/ or a vowel.
    const T_AFTER = new Set(['S', 'F', 'K', 'P', 'SH', 'CH']), D_AFTER = new Set(['N', 'L', 'Z', 'V', 'G', 'B']);
    function elideTD(ph) {
      const out = [];
      for (let i = 0; i < ph.length; i++) {
        const c = ph[i];
        if (c === 'T' || c === 'D') {
          const a = skipBefore(ph, i), b = nextWordStart(ph, i), nb = b >= 0 ? PH[ph[b]] : null;
          // unstressed "and" (AX N D) keeps its /d/: it's the word people listen for
          const isAnd = c === 'D' && ph[a] === 'N' && ph[skipBefore(ph, a)] === 'AX';
          if (a >= 0 && !isAnd && (c === 'T' ? T_AFTER : D_AFTER).has(ph[a]) && nb && !VOWELS.has(ph[b]) && ph[b] !== 'HH' && ph[b] !== 'Y' && nb.t !== 'P') continue;
        }
        out.push(c);
      }
      return out;
    }

    // GA flapping (the caller skips RP): /t d/ between a vowel and an UNSTRESSED vowel.
    function applyFlap(phon){
      const out = phon.slice();
      for (let i = 1; i < out.length; i++) {
        if (out[i] !== 'T' && out[i] !== 'D') continue;
        let a = i - 1; while (isMark(out[a])) a--;
        if (!VOWELS.has(out[a]) && out[a] !== 'R') continue;
        // Across a word gap a final /t d/ flaps before a vowel whatever its stress: "get it",
        // "what a", "at all" (Kahn 1976; Patterson and Connine 2001). David voiced a fifth of
        // his /t/ this way and the voice none.
        // A flap from /t/ is DT, from /d/ DX: they sound alike, but the vowel before keeps a
        // little of its difference (PH's DT).
        const flap = out[i] === 'T' && TUNING.lenite > 0 ? 'DT' : 'DX';
        if (_sold && out[i + 1] === '_' && (out[a - 1] === '!' || (out[a - 1] === '*' && out[a - 2] === '>'))) continue;      // a word a call leans on keeps its T: "WHAT a game", not "whadda"
        if (out[i + 1] === '_' && TUNING.lenite > 0) {
          let j = i + 2; while (isMark(out[j])) j++;
          if (VOWELS.has(out[j])) out[i] = flap;
          continue;
        }
        // a marker before the vowel means stressed: no flap ("atomic")
        const b = i + 1;
        if (isMark(out[b])) continue;
        if (!VOWELS.has(out[b])) continue;
        out[i] = flap;
      }
      return out;
    }

    // Drawn-out words: 3+ of one letter collapse to whichever of one or two the
    // dictionary knows, and that sound is held. see docs/systems-procedural-audio.md#drawn-out-words
    const known = (w) => !!(lexLook(w) || dictLook(w) || cmuLook(w) || CONTRACT[w]);
    function elongation(tok) {
      const letters = String(tok).replace(/[^A-Za-z']/g, '');
      const runs = []; const re = /([A-Za-z])\1{2,}/g; let m;
      while ((m = re.exec(letters))) runs.push({ at: m.index, len: m[0].length, ch: m[1].toLowerCase() });
      if (!runs.length) return null;
      const build = (k) => {
        let out = '', last = 0;
        runs.forEach((r, i) => { out += letters.slice(last, r.at) + letters[r.at].repeat(((k >> i) & 1) + 1); last = r.at + r.len; });
        return out + letters.slice(last);
      };
      // Doubled first, then single, then mixes; at a word's END single first ("Sooooo" is so).
      const all = (1 << Math.min(runs.length, 3)) - 1;
      const last = runs[runs.length - 1], final = last.at + last.len === letters.length;
      const order = final ? [0, all] : [all, 0]; for (let j = 1; j < all; j++) order.push(j);
      let k = 0;
      for (const j of order) if (known(build(j).toLowerCase())) { k = j; break; }
      // The longest run is held.
      let hold = 0, at = 0, shift = 0;
      runs.forEach((r, i) => { if (r.len > runs[hold].len) hold = i; });
      runs.forEach((r, i) => { const kept = ((k >> i) & 1) + 1; if (i === hold) at = r.at - shift; shift += r.len - kept; });
      return { word: build(k), ch: runs[hold].ch, at, n: runs[hold].len };
    }
    // Puts '~n' before the sound the held letter spelled: vowels by vowel group
    // (silent e aside), an h after a vowel holds the vowel; on a mismatch, the
    // stressed vowel.
    const LONG_SOUND = { s: ['S', 'Z', 'SH'], z: ['Z', 'S', 'ZH'], m: ['M'], n: ['N', 'NG'], l: ['L'], r: ['R', 'ER'], f: ['F'], v: ['V'], w: ['W'], y: ['Y', 'IY'] };
    function markLong(ph, el) {
      const word = el.word.toLowerCase();
      const isVL = (i) => 'aeiou'.includes(word[i]) || (word[i] === 'y' && i > 0);
      let idx = -1;
      const vowelish = 'aeiou'.includes(el.ch) || (el.ch === 'y' && el.at > 0) || (el.ch === 'h' && el.at > 0 && isVL(el.at - 1));
      if (vowelish) {
        const pos = el.ch === 'h' ? el.at - 1 : el.at;
        const groups = [];
        for (let i = 0; i < word.length; i++) if (isVL(i) && !(i > 0 && isVL(i - 1))) groups.push(i);
        let g = 0; for (let j = 0; j < groups.length; j++) if (groups[j] <= pos) g = j;
        const vi = []; for (let i = 0; i < ph.length; i++) if (VOWELS.has(ph[i])) vi.push(i);
        let n = groups.length;
        if (n === vi.length + 1 && /[^aeiou]e[sd]?$/.test(word) && g < n - 1) n--;   // a silent e
        if (n === vi.length && vi.length) idx = vi[g];
        else if (groups.length > 1 && vi.length) idx = vi[Math.round(g / (groups.length - 1) * (vi.length - 1))];
        else {
          const s = ph.findIndex((p, i) => (p === '*' || p === '!') && VOWELS.has(ph[i + 1]));
          idx = s >= 0 ? s + 1 : vi[0] ?? -1;
        }
      } else if (LONG_SOUND[el.ch]) {
        let best = Infinity;
        const want = el.at / Math.max(1, word.length - 1);
        for (let i = 0; i < ph.length; i++) {
          if (!LONG_SOUND[el.ch].includes(ph[i])) continue;
          const d = Math.abs(i / Math.max(1, ph.length - 1) - want);
          if (d < best) { best = d; idx = i; }
        }
      }
      if (idx >= 0) ph.splice(idx, 0, '~' + el.n);
    }

    // Phrase-level accent passes (placeAccents): nucleus, given/new, minor breaks,
    // compound stress.

    // Minor break before one of these after MINOR_MIN syllables, with MINOR_TAIL
    // left. "of" and "to" never break.
    const BREAK_BEFORE = new Set(('and or but nor so because while when where whereas until unless ' +
      'although though since after before with from for in on at by into onto through across ' +
      'around behind between under over without toward towards against during among along beyond').split(' '));
    const MINOR_MIN = 10, MINOR_TAIL = 4;
    // A clause starts sooner: before a conjunction or a relative word a break comes after 7
    // syllables. Kokoro, reading the game's own lines, paused there after 5 to 9 ("I remember
    // getting caught out in the rain | and..."), where ORACLE, at 10 for every word, broke at
    // a fifth of its rate; VCTK's readers paused before these words 3 to 5% of the time against
    // 1% elsewhere (2026-12-01).
    // Only in a long stretch (16 syllables or more, before and after), so an ordinary call
    // ("Vale takes it down the left side and fires a shot on goal", 15) stays one phrase.
    const MINOR_MIN_CLAUSE = 7, MINOR_LONG_CLAUSE = 16;
    const CLAUSE_BREAK = new Set('and but or so because while when where whereas until unless although though since who which'.split(' '));
    // ... or before an auxiliary after a long subject: the subject-verb break, the one
    // Bachenko & Fitzpatrick (1990) found readers make most ("the man who sold the old
    // car | was arrested"). Needs a content word before it, as the others do.
    const AUX_BREAK = new Set(('is are was were has have had will would can could should must ' +
      'might may shall does did').split(' '));

    // A repeated word right after one of these keeps its accent.
    const CONTRAST = new Set(['not', 'but', 'or', 'nor', 'than', 'versus', 'vs']);
    const CONTRAST_ACC = new Set(['not', 'but', 'instead', 'rather', 'only', 'even', 'than', 'versus', 'vs']);
    const lemma = (w) => {
      w = w.replace(/'s?$/, '');
      if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
      if (w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
      if (w.length > 3 && /[^su]s$/.test(w)) return w.slice(0, -1);
      return w;
    };

    // Compound stress ("FIRE station"), deliberately narrow: a wrong compound costs
    // more than a missed one.
    const COMPOUND_HEAD = new Set(('station rink room shop store street truck board ball game light line ' +
      'field yard lot bag box case fight team match drink kit gun bomb cell club bar office bill card deck ' +
      'ticket market house hall player fan shift job stop plant tower driver boat window phone lane').split(' '));
    const NOT_MODIFIER = new Set((
      // adjectives, ordinals, colours
      'new old big small little great good bad long short high low hot cold warm cool wet dry dark bright ' +
      'clean dirty empty full free real whole same other own next last first second third final only main ' +
      'public private local open closed late early young dead live red blue green black white grey gray ' +
      'brown yellow orange pink purple ' +
      // materials
      'stone glass steel iron wooden brick plastic metal concrete leather gold silver copper tin rubber ' +
      // determiners and numbers that FUNC doesn't hold
      'this these those every each no all both such what which whose many few more most much several another ' +
      'one two three four five six seven eight nine ten eleven twelve twenty hundred thousand ' +
      // verbs with a bare noun object
      'play hit take make get give find keep leave see need want buy sell build run own').split(' '));
    const ADJ_END = /(ful|ous|ive|able|ible|less|ish|est|ly|[^e]ed|'s)$/;
    // Exceptions either way.
    const COMPOUND_FIRST = new Set(['white house', 'high school', 'hot dog', 'green room']);
    const COMPOUND_FINAL = new Set(['town hall', 'city hall', 'black market']);
    function isCompound(a, b) {
      const pair = a + ' ' + b;
      if (COMPOUND_FIRST.has(pair)) return true;
      if (COMPOUND_FINAL.has(pair)) return false;
      if (!COMPOUND_HEAD.has(lemma(b))) return false;
      return !NOT_MODIFIER.has(a) && !ADJ_END.test(a) && a.length > 1;
    }

    // `seq` is textToPhonemes' working run: break and juncture codes, and one entry per
    // word ({ ph, w, func, emph, syl }). Returns the flat phoneme run.
    // A list ("apples, pears, plums and grapes") rises on every item and falls on the
    // last. A sentence is a list when it has two commas or more, every chunk between them
    // is four words or fewer, and the last chunk holds 'and' or 'or': its commas become
    // '_L', and a short '_LA' goes in before the 'and', so the item before it rises too.
    function markLists(seq) {
      const LIST_JOIN = new Set(['and', 'or']);
      const LIST_LIGHT = new Set(['a', 'an', 'the', 'of', 'some']);
      let st = 0;
      for (let i = 0; i <= seq.length; i++) {
        const e = seq[i];
        if (i < seq.length && !(typeof e === 'string' && PH[e] && PH[e].term) && e !== '__') continue;
        const commas = [], words = [];
        for (let k = st; k < i; k++) {
          if (seq[k] === '_C') commas.push(k);
          else if (typeof seq[k] === 'object') words.push(k);
        }
        if (commas.length >= 2) {
          const bounds = [st, ...commas, i];
          const chunks = bounds.slice(1).map((b, n) => words.filter(k => k > bounds[n] && k < b));
          const last = chunks[chunks.length - 1];
          const join = last.findIndex(k => LIST_JOIN.has(seq[k].w));
          // after the 'and', articles and 'of' don't count: 'and a bag of grapes' is three, where
          // five words failed it ('and the lights were off' is still five)
          const tail = TUNING.listFlat > 0 ? last.slice(join + 1).filter(k => !LIST_LIGHT.has(seq[k].w)).length + 1 : last.length - join;
          // join 0 is a comma before the 'and' ('pears, and grapes'): that comma is the item's own
          // (and its items short, or 'home, the door was open, and ...' is a list)
          const oxford = join === 0 && TUNING.listFlat > 0 && chunks.slice(1, -1).every(c => c.length <= 3) && tail <= 3;
          if ((join > 0 || oxford) && chunks.slice(1, TUNING.listFlat > 0 ? -1 : undefined).every(c => c.length && c.length <= 4) && join <= 4 && tail <= (TUNING.listFlat > 0 ? 3 : 4)) {
            for (const k of commas) seq[k] = '_L';
            if (!oxford) {
              let at = last[join];
              if (seq[at - 1] === '_') seq[at - 1] = '_LA'; else seq.splice(at, 0, '_LA');
              i++;
            }
          }
        }
        st = i + 1;
      }
      return seq;
    }

    function placeAccents(seq) {
      const isWord = e => e !== null && typeof e === 'object';
      const content = e => isWord(e) && !e.func;
      const nextWord = (i) => { let j = i + 1; while (seq[j] === '_') j++; return isWord(seq[j]) ? j : -1; };

      // 0. Two primaries in one word: the lexicon gives them to letter names ("TV", "OK",
      // "ATM"), the -teens and compounds like "outside" and "downstairs". The last is the
      // word's stress and the others secondary ("nineTEEN", "T.V."), or it carried two
      // accents; the rhythm rule (5) moves it back when a stress follows straight on.
      if (TUNING.secondary > 0) for (const e of seq) {
        if (!isWord(e) || e.ph.filter(p => p === '*').length < 2) continue;
        const last = e.ph.lastIndexOf('*');
        e.ph = e.ph.map((p, k) => (p === '*' && k !== last ? '~' : p));
      }
      // 1. Compounds: the second noun gives its accent to the first.
      for (let i = 0; i < seq.length; i++) {
        const a = seq[i]; if (!content(a) || a.emph) continue;
        const j = nextWord(i); if (j < 0) continue;
        const b = seq[j];
        if (content(b) && !b.emph && isCompound(a.w, b.w)) b.tail = true;
      }

      // 2. Given/new: a content word already said in this line loses its accent,
      // unless it is in caps or follows a contrast word.
      // `_given` carries the words a channel said in its last few lines.
      const said = new Set(_given || []); let p1 = null, p2 = null;
      for (const e of seq) {
        if (!isWord(e)) continue;
        if (!e.func) {
          const l = lemma(e.w);
          const contrast = (p1 && CONTRAST.has(p1.w)) || (p2 && CONTRAST.has(p2.w));
          if (l.length >= 3 && said.has(l) && !e.emph && !contrast) e.given = true;
          said.add(l);
        }
        p2 = p1; p1 = e;
      }
      _said = said;

      // 3. Minor breaks in a long unpunctuated stretch, replacing the juncture before a
      // conjunction or preposition that follows a content word.
      let syl = 0;
      for (let i = 0; i < seq.length; i++) {
        const e = seq[i];
        if (isBreak(e)) { syl = 0; continue; }
        if (!isWord(e)) continue;
        if ((BREAK_BEFORE.has(e.w) || AUX_BREAK.has(e.w) || CLAUSE_BREAK.has(e.w)) && syl >= (CLAUSE_BREAK.has(e.w) ? MINOR_MIN_CLAUSE : MINOR_MIN) && seq[i - 1] === '_') {
          let k = i - 2; while (seq[k] === '_') k--;
          if (content(seq[k]) && !BREAK_BEFORE.has(seq[k].w)) {
            let tail = 0;
            for (let m = i + 1; m < seq.length && !isBreak(seq[m]); m++) if (isWord(seq[m])) tail += seq[m].syl;
            if (tail >= MINOR_TAIL && (syl >= MINOR_MIN || syl + tail >= MINOR_LONG_CLAUSE)) { seq[i - 1] = '_M'; syl = 0; }
          }
        }
        syl += e.syl;
      }

      // Fillers ("uh", ", you know", "I mean,", a hedging "kind of") are said quick and
      // flat: no accent, and '=' before them shortens every sound up to the next juncture.
      const brk = i => i < 0 || i >= seq.length || isBreak(seq[i]);
      const wordAt = (i, d) => { let j = i + d; while (seq[j] === '_') j += d; return j; };
      for (let i = 0; i < seq.length; i++) {
        const e = seq[i];
        if (!isWord(e) || e.emph) continue;
        if (FILLER_ONE.has(e.w)) { e.filler = true; continue; }
        const j = wordAt(i, 1), b = seq[j];
        if (!isWord(b) || b.emph) continue;
        const pair = e.w + ' ' + b.w;
        const edged = brk(wordAt(i, -1)) || brk(wordAt(j, 1));
        const prev = seq[wordAt(i, -1)];
        const hedge = (pair === 'kind of' || pair === 'sort of') && !(isWord(prev) && HEDGE_NOT.has(prev.w));
        if ((FILLER_TWO.has(pair) && edged) || hedge) { e.filler = b.filler = true; i = j; }
      }
      for (const e of seq) if (isWord(e) && e.filler) { e.func = true; e.given = false; }

      // 4. One nucleus per phrase: last caps word, else last new content word,
      // else last given one (which gets its accent back).
      const nucleus = (from, to) => {
        let emph = -1, fresh = -1, given = -1;
        if (_sold && from > 0 && seq[from - 1] === '_C') {
          const said = seq.slice(from, to).filter(isWord);
          if (said.length && said.every(e => ADDRESS.has(e.w) && !e.emph)) { for (const e of said) e.tail = true; return; }
        }
        let end = to - 1; while (end > from && !isWord(seq[end])) end--;
        if (content(seq[end]) && WHEN.has(seq[end].w) && !seq[end].emph && seq.slice(from, end).some(e => content(e) && !e.given && !e.tail && !e.filler)) seq[end].tail = true;
        for (let i = from; i < to; i++) {
          const e = seq[i];
          if (!isWord(e) || !e.ph.some(p => p === '*' || p === '!')) continue;
          if (e.emph) emph = i;
          else if (e.func) continue;
          else if (!e.given && !e.tail) fresh = i;
          else if (e.given) given = i;
        }
        let at = emph >= 0 ? emph : fresh >= 0 ? fresh : given;
        // Nothing to accent ("I did it.", "get out of here."): the last word takes it,
        // or every accent is a rising pre-nuclear one and the phrase ends on a climb.
        // A pronoun at the end doesn't take it ("I DID it"), unless it's all there is.
        if (at < 0) {
          let last = -1;
          for (let i = to - 1; i >= from && at < 0; i--) {
            const e = seq[i];
            if (!isWord(e) || e.filler || !e.ph.some(p => VOWELS.has(p))) continue;
            if (last < 0) last = i;
            if (!PRONOUN.has(e.w)) at = i;
          }
          if (at < 0) at = last;
          if (at >= 0 && !seq[at].ph.some(p => p === '*' || p === '!')) {
            const ph = seq[at].ph, v = ph.findIndex(p => VOWELS.has(p));
            seq[at].ph = [...ph.slice(0, v), '*', ...ph.slice(v)];
          }
        }
        if (at >= 0) { seq[at].nucleus = true; seq[at].given = false; seq[at].tail = false; }
      };
      let from = 0;
      for (let i = 0; i < seq.length; i++) if (isBreak(seq[i])) { nucleus(from, i); from = i + 1; }
      nucleus(from, seq.length);

      // 5. THE RHYTHM RULE (Liberman and Prince 1977; Hayes 1984). A word stressed on its
      // last syllable with a secondary before it gives its stress back to the secondary
      // when an accented word stressed on its first follows straight on: "thirTEEN" but
      // "THIRteen MEN", "outSIDE" but "OUTside WORK", "TV" but "T.V. SHOW". Never the
      // nucleus, never across a break.
      if (TUNING.secondary > 0) {
        const accented = (e) => isWord(e) && !e.given && !e.tail && !e.filler && e.ph.includes('*');
        const vowelsOf = (ph) => ph.filter(p => VOWELS.has(p)).length;
        const stressAt = (ph) => { let v = 0; for (let k = 0; k < ph.length; k++) { if (VOWELS.has(ph[k])) v++; if (ph[k] === '*') return v; } return -1; };
        for (let i = 0; i < seq.length; i++) {
          const a = seq[i]; if (!accented(a) || a.nucleus || a.emph) continue;
          const j = nextWord(i); if (j < 0 || !accented(seq[j])) continue;
          const at = stressAt(a.ph), sec = a.ph.indexOf('~');
          if (sec < 0 || sec > a.ph.indexOf('*') || at !== vowelsOf(a.ph) - 1) continue;   // stressed on its last vowel
          if (stressAt(seq[j].ph) !== 0) continue;   // the next word's stress must be on its first vowel
          a.ph = a.ph.map((p, k) => (k === sec ? '*' : p === '*' ? '~' : p));
        }
      }

      // 6. Contrast takes L+H* (Pierrehumbert and Hirschberg 1990): the first accented word
      // after 'not', 'but', 'instead', 'only' and the like in the same phrase scoops, a dip
      // then a late peak, 'this one, not that one'. 'or' isn't one: 'tea or coffee?' offers.
      if (TUNING.contrast > 0) for (let i = 0; i < seq.length; i++) {
        if (!isWord(seq[i]) || !CONTRAST_ACC.has(seq[i].w)) continue;
        for (let j = i + 1; j < seq.length && !isBreak(seq[j]); j++) {
          const b = seq[j]; if (!isWord(b)) continue;
          if (!b.func && !b.given && !b.tail && !b.filler && (b.ph.includes('*') || b.ph.includes('!'))) { b.contrast = true; break; }
        }
      }

      // "WHAT a game!": the exclamation hits its first word, and nothing in it is held ('>>').
      // Holding "what" was worse than useless: "whaat a save" was heard as "I want to save".
      if (_sold) for (let i = 0; i < seq.length; i++) {
        const j = isWord(seq[i]) && seq[i].w === 'what' && !seq[i].emph ? nextWord(i) : -1; if (j < 0 || (seq[j].w !== 'a' && seq[j].w !== 'an')) continue;
        let k = j + 1, last = -1; while (k < seq.length && !isBreak(seq[k])) { if (isWord(seq[k])) last = k; k++; }
        if (last >= 0 && seq[last].nucleus && OCCASION.has(seq[last].w) && !seq[last].emph && (seq[k] === '_X' || seq[k] === '_XX')) seq[i].what = '>>';
      }

      const out = [];
      for (const e of seq) {
        if (!isWord(e)) { out.push(e); continue; }
        let ph = e.ph;
        if (e.what) { ph = ph.filter(p => p !== '*' && p !== '!' && p !== '~'); const v = ph.findIndex(p => VOWELS.has(p)); out.push(...ph.slice(0, v), ...e.what, '*', ...ph.slice(v)); continue; }
        // a deaccented word keeps where its stress is, as a secondary: the length and the
        // press without the pitch ("a CONversation ... the conversation")
        if (e.given || e.tail) ph = TUNING.secondary > 0 ? ph.map(p => (p === '*' ? '~' : p)) : ph.filter(p => p !== '*');
        if (e.filler) ph = ['=', ...ph.filter(p => p !== '*' && p !== '!')];
        if (e.nucleus) {
          const s = ph.includes('!') ? ph.indexOf('!') : ph.indexOf('*');
          if (s >= 0) ph = [...ph.slice(0, s), '+', ...ph.slice(s)];
        }
        if (_sold && !e.filler && ACTION.has(e.w)) { const s = ph.findIndex(p => p === '*' || p === '!' || p === '~'); if (s >= 0) ph = [...ph.slice(0, s), '>', ph[s] === '~' ? '*' : ph[s], ...ph.slice(s + 1)]; }
        // '%' before the stress mark: this accent is a contrast's scoop
        if (e.contrast) { const s = ph.includes('!') ? ph.indexOf('!') : ph.indexOf('*'); if (s >= 0) ph = [...ph.slice(0, s), '%', ...ph.slice(s)]; }
        out.push(...ph);
      }
      return out;
    }

    // One held vowel per terminal phrase of a sold line: last emphatic, else the
    // '+' nucleus, else the last stressed. '^' replaces the '+'. An action word ('>') comes out emphatic, but doesn't take
    // the hold for it: "he SHOOTS, and it's in the neeet!"
    const REPEAT_LONG = '~2';                                    // as if it were written with two of its letter; the rest is volume
    function soldNucleus(phon) {
      const res = []; let seg = [];
      const flush = () => {
        const back = seg.some(isDrawn) ? null : repeated(seg);
        if (back) { seg.splice(back.last - 1, 1, '!', REPEAT_LONG); for (const k of back.quick) seg.splice(k, 0, '='); }
        if (!seg.some(isDrawn) && !seg.some((p, k) => p === '>' && seg[k + 1] === '>')) {
          let best = -1, bestP = 0;
          for (let k = 0; k + 1 < seg.length; k++) {
            if ((seg[k] === '!' || seg[k] === '*') && VOWELS.has(seg[k + 1])) {
              let q = k - 1; while (seg[q] === '>' || seg[q] === '%') q--;                   // ("but we have a WINNER": a contrast's mark stands between)
              const pr = seg[k] === '!' ? 3 : seg[q] === '+' ? 2 : 1;
              if (pr >= bestP) { best = k + 1; bestP = pr; }
            }
          }
          if (best >= 0) {
            seg.splice(best, 0, '^');
            let p = best - 2; while (seg[p] === '>' || seg[p] === '%') p--;
            if (seg[p] === '+') seg.splice(p, 1);
          }
        }
        res.push(...seg.map((p, k) => (p === '*' && seg[k - 1] === '>' ? '!' : p)).filter(p => p !== '>')); seg = [];
      };
      // A word said three times running ("back, back, back!") goes short, short, then drawn out (David, 2026-12-29).
      // Gives where the last one's stressed vowel is and where the ones before it start, last first, or null. The first can end a longer clause ("going back, back, back").
      const repeated = (a) => {
        const words = [[]], at = [[]];                           // between commas, and where each sound of them is
        a.forEach((p, k) => { if (p === '_C') { words.push([]); at.push([]); } else if (!isMark(p) && !isTerm(p)) { words.at(-1).push(p); at.at(-1).push(k); } });
        const bare = words.map(w => w.join(' ').replace(/^(_ )+|( _)+$/g, ''));
        for (let i = bare.length - 1; i >= 2; i--) {
          const w = bare[i];
          if (!w || w.includes('_') || bare[i - 1] !== w || !(bare[i - 2] === w || bare[i - 2].endsWith(` _ ${w}`))) continue;
          const last = at[i].find(k => VOWELS.has(a[k]) && (a[k - 1] === '*' || a[k - 1] === '!')); if (last == null) return null;
          const start = (n) => { const x = at[n].filter(k => a[k] !== '_'); let k = x[x.length - w.split(' ').length]; while (k > 0 && isMark(a[k - 1])) k--; return k; };
          const quick = []; for (let n = i - 1; n >= 0 && (bare[n] === w || bare[n].endsWith(` _ ${w}`)); n--) quick.push(start(n));
          return { last, quick };
        }
        return null;
      };
      for (const code of phon) { seg.push(code); if (isTerm(code)) flush(); }
      flush();
      return res;
    }

    // A question that opens with a wh-word falls ("Where are you going?"); a yes/no
    // question rises ("Are you going?"). So does an echo question, where the wh-word
    // comes later ("You went where?"), a bare "What?" and a "What, ..." that a
    // comma cuts off. A leading "and", "so", "well" and the like doesn't count.
    const WH_WORD = /^(what|where|when|why|who|whom|whose|which|how)('s|'d|'re|'ll|'ve)?$/;
    const WH_LEAD = new Set(['and', 'so', 'but', 'then', 'well', 'oh', 'okay', 'ok', 'now', 'or']);
    // A tag question ("It's cold, isn't it?") falls when it asks for agreement and rises
    // when it really asks, and the text can't say which; the fall is far the commoner,
    // so a tag takes the wh-question's fall. A tag is the words after the sentence's last
    // comma: an auxiliary and a pronoun ("isn't it", "do you", "won't they"), or "right"
    // or "eh" alone. Two words at least before the comma, or "Well, is it?" is a tag.
    const TAG_AUX = /^(is|isn't|are|aren't|was|wasn't|were|weren't|do|don't|does|doesn't|did|didn't|have|haven't|has|hasn't|had|hadn't|can|can't|could|couldn't|will|won't|would|wouldn't|shall|shan't|should|shouldn't|must|mustn't|ain't)$/;
    const TAG_PRO = /^(i|you|he|she|it|we|they|there|that|one)$/;
    function tagQuestion(seq) {
      let c = seq.length - 1;
      while (c >= 0 && !(typeof seq[c] === 'string' && (seq[c] === '_C' || isTerm(seq[c])))) c--;
      if (c < 1 || seq[c] !== '_C' || seq.slice(0, c).filter(x => typeof x === 'object').length < 2) return false;
      const w = seq.slice(c + 1).filter(x => typeof x === 'object').map(x => x.w);
      if (w.length === 1) return w[0] === 'right' || w[0] === 'eh';
      return w.length === 2 && TAG_AUX.test(w[0]) && TAG_PRO.test(w[1]);
    }

    function whQuestion(seq) {
      let from = seq.length;
      while (from > 0 && !(typeof seq[from - 1] === 'string' && isTerm(seq[from - 1]))) from--;
      const items = seq.slice(from);
      const words = items.filter(x => typeof x === 'object');
      if (words.length < 2) return false;
      let k = 0;
      while (k < words.length - 1 && WH_LEAD.has(words[k].w)) k++;
      if (!WH_WORD.test(words[k].w)) return false;
      // "What, you think I'm stupid?": a break straight after the wh-word.
      const at = items.indexOf(words[k]);
      return !items.slice(at + 1, items.indexOf(words[k + 1])).some(isBreak);
    }

    // HOMOGRAPHS. The lexicon keeps one pronunciation a word, and for these it's often
    // the wrong one for the line: "read" was always "red", "lead" always the metal,
    // "wind" always "wined". `homograph` picks by the word before and the word after
    // (null at a phrase edge). Each entry is [usual, other, picksOther(prev, next)].
    const wordSet = (s) => new Set(s.split(' '));
    // A verb follows these: "to record", "will close", "they refuse", "don't use".
    const H_VERB = wordSet("to will would can could should must might may shall please don't didn't won't wouldn't can't couldn't shouldn't doesn't do does did not never i you we they let's i'll you'll we'll they'll he'll she'll it'll i'd you'd we'd they'd also just always often");
    const H_OBJ = wordSet("the a an it them this that these those your my his her our their its him me us some any");
    const H_BE = wordSet("is are was were be been being am i'm we're you're they're it's he's she's that's there's");
    const H_SUBJ = wordSet("i you he she we they it who");
    // Noun/verb pairs that move the stress: a REcord, to reCORD.
    const STRESS_PAIR = {
      record: ['R * EH K ER D', 'R AX K * AO R D'], present: ['P R * EH Z AX N T', 'P R IH Z * EH N T'],
      object: ['* AA B JH EH K T', 'AX B JH * EH K T'], project: ['P R * AA JH EH K T', 'P R AX JH * EH K T'],
      permit: ['P * ER M IH T', 'P ER M * IH T'], produce: ['P R * OW D UW S', 'P R AX D * UW S'],
      progress: ['P R * AA G R EH S', 'P R AX G R * EH S'], conflict: ['K * AA N F L IH K T', 'K AX N F L * IH K T'],
      contract: ['K * AA N T R AE K T', 'K AX N T R * AE K T'], convict: ['K * AA N V IH K T', 'K AX N V * IH K T'],
      desert: ['D * EH Z ER T', 'D IH Z * ER T'], rebel: ['R * EH B AX L', 'R IH B * EH L'],
      refuse: ['R * EH F Y UW S', 'R IH F Y * UW Z'], subject: ['S * AH B JH IH K T', 'S AX B JH * EH K T'],
      suspect: ['S * AH S P EH K T', 'S AX S P * EH K T'], insult: ['* IH N S AH L T', 'IH N S * AH L T'],
      increase: ['* IH NG K R IY S', 'IH NG K R * IY S'], decrease: ['D * IY K R IY S', 'D IH K R * IY S'],
      import: ['* IH M P AO R T', 'IH M P * AO R T'], export: ['* EH K S P AO R T', 'IH K S P * AO R T'],
      contest: ['K * AA N T EH S T', 'K AX N T * EH S T'], protest: ['P R * OW T EH S T', 'P R AX T * EH S T'],
      conduct: ['K * AA N D AH K T', 'K AX N D * AH K T'], transport: ['T R * AE N S P AO R T', 'T R AE N S P * AO R T'],
      upset: ['AH P S * EH T', '* AH P S EH T'],   // "I'm upset" is the usual one; "an UPset" the noun
      address: ['* AE D R EH S', 'AX D R * EH S'], survey: ['S * ER V EY', 'S ER V * EY'],
      escort: ['* EH S K AO R T', 'IH S K * AO R T'], extract: ['* EH K S T R AE K T', 'IH K S T R * AE K T'],
      convert: ['K * AA N V ER T', 'K AX N V * ER T'], console: ['K * AA N S OW L', 'K AX N S * OW L'],
      compound: ['K * AA M P AW N D', 'K AX M P * AW N D'], discount: ['D * IH S K AW N T', 'D IH S K * AW N T'],
      torment: ['T * AO R M EH N T', 'T AO R M * EH N T'], reject: ['R * IY JH EH K T', 'R IH JH * EH K T'],
      attribute: ['* AE T R AX B Y UW T', 'AX T R * IH B Y UW T'], perfect: ['P * ER F EH K T', 'P ER F * EH K T'],
    };
    // A pair word with an object straight after it is the verb ("record the show", "they
    // protest the cuts", "present your papers"), unless a determiner sits before it ("the
    // record the band made" stays a noun). Only a cue word before it said so, so a line
    // that opened on the verb, or a noun subject before it, always got the noun.
    const pairVerb = (p, n) => H_VERB.has(p) || (H_OBJ.has(n) && !H_OBJ.has(p) && p !== 'of' && p !== 'on' && p !== 'in');
    const LIVE_ADJ_PREV = new Set([...wordSet("go goes went going gone reporting broadcasting coming streaming airing a an the"), ...H_BE]);
    const LIVE_ADJ_NEXT = wordSet("from music wire wires round rounds ammo ammunition feed feeds show shows broadcast broadcasts bait coverage action audience tv television event events footage shot shots picture pictures studio grenade grenades current rail mic microphone camera cameras stream recording album performance band");
    const LEAD_METAL_NEXT = wordSet("pipe pipes paint poisoning shot weight weights lined apron sheet sheets crystal solder foil bullet bullets pencil pencils acid flashing seal seals ingot ingots glass based free");
    // "she read" can only be the past (the present is "reads"); so can "has read", "was read".
    const READ_PAST_PREV = wordSet("have has had having i've you've we've they've who've he she it was were been be being is are");
    const WIND_VERB_NEXT = wordSet("it them the a your his her my our their back round around");
    const CLOSE_OBJ = wordSet("the a an it them that this these those your my his her our their its down off out ranks shop deal door doors eyes gap gaps");
    const HOMOGRAPH = {
      read:  ['R * IY D', 'R * EH D', (p) => READ_PAST_PREV.has(p)],
      lead:  ['L * IY D', 'L * EH D', (p, n) => p === 'of' || LEAD_METAL_NEXT.has(n)],
      leads: ['L * IY D Z', 'L * IY D Z', () => false],
      live:  ['L * IH V', 'L * AY V', (p, n) => (p === null && n === null) || LIVE_ADJ_PREV.has(p) || LIVE_ADJ_NEXT.has(n)],
      wind:  ['W * IH N D', 'W * AY N D', (p, n) => n === 'up' || n === 'down' || ((p === null || H_VERB.has(p)) && WIND_VERB_NEXT.has(n))],
      winds: ['W * IH N D Z', 'W * AY N D Z', (p, n) => n === 'up' || n === 'down'],
      // the past of "wind": "wound up", or a subject then an object ("he wound the clock")
      wound: ['W * UW N D', 'W * AW N D', (p, n) => ['up', 'down', 'round', 'around', 'tight', 'tighter', 'tightly'].includes(n) || (H_SUBJ.has(p) && H_OBJ.has(n))],
      close: ['K L * OW S', 'K L * OW Z', (p, n) => (p === null || H_VERB.has(p)) && CLOSE_OBJ.has(n)],
      use:   ['Y * UW S', 'Y * UW Z', (p, n) => H_VERB.has(p) || (p === null && H_OBJ.has(n))],
      used:  ['Y * UW Z D', 'Y * UW S T', (p, n) => n === 'to'],
    };
    for (const [w, [noun, verb]] of Object.entries(STRESS_PAIR)) {
      // A verb after a verb cue; otherwise the noun, the commoner in this game's lines.
      HOMOGRAPH[w] = [noun, verb, (p, n) => (TUNING.secondary > 0 ? pairVerb(p, n) : H_VERB.has(p))];
      // The -s form: "she records" against "the records".
      const s = (ph) => { const last = ph.split(' ').pop(); return ph + (SIBILANT.has(last) ? ' IH Z' : VOICED_END.has(last) ? ' Z' : ' S'); };
      HOMOGRAPH[w + 's'] = [s(noun), s(verb), (p) => p === 'he' || p === 'she' || p === 'it' || p === 'who'];
    }
    // Found against Kokoro and the readers (2026-12-01): each was said one way in every context.
    const TEAR_DROP_NEXT = wordSet("gas drop drops ran runs rolled rolls fell falls streamed duct ducts slid");
    Object.assign(HOMOGRAPH, {
      // a teardrop after a determiner or before what it does; the verb otherwise ("tear it up")
      tear:  ['T * EH R', 'T * IH R', (p, n) => wordSet("a the his her my your our their one single no first last").has(p) || TEAR_DROP_NEXT.has(n)],
      tears: ['T * IH R Z', 'T * EH R Z', (p) => p === 'he' || p === 'she' || p === 'it' || p === 'who'],
      // the quarrel rhymes with "cow": "a row about money", "the row with her"
      row:   ['R * OW', 'R * AW', (p, n) => (p === 'a' || p === 'the' || p === 'big' || p === 'blazing') && ['about', 'with', 'over', 'between'].includes(n)],
      // "I am content", "content with that": the adjective, stressed late
      content: ['K * AA N T EH N T', 'K AX N T * EH N T', (p, n) => H_BE.has(p) || wordSet("feel feels felt seem seems seemed quite perfectly very so more less not").has(p) || n === 'to' || n === 'with'],
      // the verbs voice their /s/: "excuse me", "to house them"
      excuse: ['IH K S K Y * UW S', 'IH K S K Y * UW Z', (p, n) => H_VERB.has(p) || (p === null && H_OBJ.has(n))],
      house: ['HH * AW S', 'HH * AW Z', (p, n) => wordSet("to will would can could should must might").has(p) && H_OBJ.has(n)],
    });
    // -ate words: the verb keeps a full "-ATE" (to sepaRATE), the adjective or noun reduces it
    // ("keep them SEParit", "an ESTimit"). The lexicon gives the word; context picks the vowel.
    const ATE_PAIR = wordSet("separate estimate moderate alternate graduate associate deliberate duplicate approximate intimate advocate delegate articulate appropriate elaborate subordinate coordinate degenerate aggregate animate designate initiate");
    function ateForm(w, prev, next) {
      const ph = pronounceWord(w); if (!ph) return null;
      const v = ph.map(p => VOWELS.has(p)).lastIndexOf(true); if (v < 0 || ph[v + 1] !== 'T') return null;
      const out = ph.slice(); const mark = isMark(out[v - 1]) ? v - 1 : -1;
      const verb = pairVerb(prev, next) || (prev === null && H_OBJ.has(next));
      if (verb) { out[v] = 'EY'; if (mark < 0) out.splice(v, 0, '~'); }
      else { out[v] = 'AX'; if (mark >= 0 && out[mark] !== '*' && out[mark] !== '!') out.splice(mark, 1); }
      return out;
    }
    // `prev`/`next`: the neighbouring words, lower case, or null at a phrase edge. A
    // book's own lexicon entry wins, as it does over everything else.
    function homograph(w, prev, next) {
      if (ATE_PAIR.has(w) && !lexLook(w)) return ateForm(w, prev ?? null, next ?? null);
      const e = HOMOGRAPH[w];
      if (!e || lexLook(w)) return null;
      return (e[2](prev ?? null, next ?? null) ? e[1] : e[0]).split(' ');
    }
    // The word before the one textToPhonemes is on, or null past a break.
    function prevWordIn(seq) {
      for (let k = seq.length - 1; k >= 0; k--) {
        const e = seq[k];
        if (typeof e === 'object') return e.w;
        if (isBreak(e)) return null;
      }
      return null;
    }

    const ABBREV = new Set(['mr','mrs','ms','dr','st','jr','sr','prof','sgt','lt','capt','col','gen','inc','ltd','vs','approx','dept']);   // not "no": "no." usually ends a sentence
    // A laugh written out ("ha", "haha", "heh", "hehehe", "hah", "hee"; not "he"): one
    // pulse per syllable, each an /h/ and a short breathy vowel, the first accented.
    const LAUGH = /^(?:h(?:a|e|ee)h?){1,8}$/;
    function laughPhones(w) {
      if (w === 'he' || !LAUGH.test(w)) return null;
      const ph = [];
      for (const m of w.matchAll(/h(a|ee|e)/g)) ph.push('HH', ...(ph.length ? [] : ['*']), m[1] === 'a' ? 'HA' : 'HE');
      return ph.length ? ph : null;
    }

    function textToPhonemes(text){
      const seq = [];
      // ⚠ Multi-character marks first in the alternation, or "..." is three stops.
      // A single hyphen stays inside the word.
      // A curly apostrophe inside a word is an apostrophe: without this "don’t" missed
      // the contraction and came out "dahnt". A closing quote (no letter after) stays.
      text = String(text).replace(/([A-Za-z])[’ʼ](?=[A-Za-z])/g, "$1'");
      const toks = expandNumbers(text).trim().split(/(\s+|\.{2,}|!{2,}|…|—|–|-{2,}|[.,!?;:()])/).filter(Boolean);
      const PUNCT = /^(\.{2,}|!{2,}|…|—|–|-{2,}|[.,!?;:()])$/;
      // Adjacent marks are one silence: the longer wins.
      const pushBreak = code => {
        while (seq.length && seq[seq.length-1] === '_') seq.pop();
        const last = seq[seq.length-1];
        if (isBreak(last)) {
          if (PH[code].d > PH[last].d || (PH[code].term && !PH[last].term)) seq[seq.length-1] = code;
          return;
        }
        seq.push(code);
      };
      //   mixed case      → the caps words are emphatic
      //   all caps, SHORT → a shout; every word is emphatic
      //   all caps, LONG  → a title card; no emphasis
      const { shout, shouty } = lineCaps(text);
      for (let i = 0; i < toks.length; i++) {
        const tok = toks[i];
        if (/^\s+$/.test(tok)) { tok.includes('\n') ? pushBreak('_P') : seq.push('_'); continue; }
        if (/^\.{2,}$|^…$/.test(tok)) { pushBreak('_E'); continue; }
        if (/^,$/.test(tok))          { pushBreak('_C'); continue; }
        if (/^[;:]$/.test(tok))       { pushBreak('_S'); continue; }
        if (/^(—|–|-{2,})$/.test(tok)) { pushBreak('_D'); continue; }
        if (tok === '(' || tok === ')') { pushBreak(tok === '(' ? '_PO' : '_PC'); continue; }
        if (/^\.$/.test(tok)) {
          // Not a sentence end after an abbreviation or a single letter ("J. Vale").
          const prev = (i ? toks[i-1] : '').replace(/[^A-Za-z]/g, '');
          if (/^[A-Za-z]$/.test(prev) || ABBREV.has(prev.toLowerCase())) { seq.push('_'); continue; }
          pushBreak('__'); continue;
        }
        if (/^!$/.test(tok))          { pushBreak('_X'); continue; }
        if (/^!{2,}$/.test(tok))      { pushBreak('_XX'); continue; }
        if (/^\?$/.test(tok))         { pushBreak(whQuestion(seq) || tagQuestion(seq) ? '_QW' : '_Q'); continue; }
        // Phrase edge: nothing but whitespace between here and a mark or the end.
        let j = i + 1; while (j < toks.length && /^\s+$/.test(toks[j])) j++;
        const edge = j >= toks.length || PUNCT.test(toks[j]);
        const el = elongation(tok);
        const said = el ? el.word : tok;
        const w = said.toLowerCase().replace(/[^a-z']/g, '');
        const next = edge ? null : toks[j].toLowerCase().replace(/[’]/g, "'").replace(/[^a-z']/g, '') || null;
        let ph = laughPhones(w) || stressWord(homograph(w, prevWordIn(seq), next) || pronounceWord(said), w, edge);
        if (!shouty && (shout || (isEmphatic(said) && !(TUNING.secondary > 0 && isInitialism(said, ph))))) {
          const at = ph.indexOf('*');
          if (at >= 0) ph[at] = '!';                       // promote the lexical accent
          else {                                           // a deaccented function word can still be emphasised
            const v = ph.findIndex(x => VOWELS.has(x));
            if (v >= 0) ph.splice(v, 0, '!');
          }
        }
        if (el) markLong(ph, el);
        const func = FUNC.has(w);
        seq.push({ ph, w, func, emph: ph.includes('!'), syl: ph.filter(p => VOWELS.has(p)).length });
      }
      return placeAccents(markLists(seq));
    }

    // The name IS the voice: nothing stored.
    function hashName(s){
      let h = 2166136261 >>> 0; s = (s||'').toLowerCase().trim();
      for (let i=0;i<s.length;i++){ h ^= s.charCodeAt(i); h = Math.imul(h,16777619); }
      return h >>> 0;
    }
    function mulberry32(a){ return function(){ a|=0; a=a+0x6D2B79F5|0; let t=Math.imul(a^a>>>15,1|a); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
    // Named voices are characters, merged over the derived voice. 'architect'
    // (the login greeting) is a warm female voice. f0 and fshift move together:
    // the PH table is adult male formants, and a female pitch needs ~15% higher.
    const NAMED_VOICES = {
      // (`sibyl`: the clear American woman whose own pitch is nearest this one's, so she's hardly moved off it. The
      // head that comes out of the ceiling, architect-head.js, is another voice altogether and asks for ORACLE.)
      architect: {
        sibyl: 'p333', sibylPitch: 1.02,
        f0: 190, fshift: 1.14, speed: 1.16, ring: 0,
        oq: 0.70,            // open and soft
        jitter: 0.004, breath: 0.006,
        lilt: 0.085, decl: 0.11,
        // ⚠ A named voice is fully authored, including traits it lacks: anything
        // absent falls to the dice. Add a new trait to every named voice.
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        vs: false,
      },
      // ⚠ The booth and desk voices are heard for hours, so they're tuned not to tire (2026-12-07):
      // pace, lilt and fall on VCTK's readers' range (the old 1.04-1.42 / 0.04-0.13 read flat and slow,
      // as the chrome attendant's did), each keeping its place in it (Leland still the slowest and
      // stillest), with a less pressed source (oq) and less brightness, mic squash and sell.
      // `sibyl` is who says them with Realistic Voices on: one speaker, or a mix ([[id, share], ...]), chosen from
      // the clear speakers (SIBYL_CLEAR), no two the same at the same pitch; `sibylPitch` is how far off their own they're set. A new presenter needs both.
      // Deadball's play-by-play man: a baritone in a booth, talking all night to
      // people who can't see the game. Low and warm (a male pitch on male
      // formants, a touch long in the tract), brisk but never gabbling, pressed
      // a little to carry over the crowd. A real voice wobbles and breathes, so
      // human variation stays full and there's a little jitter and air in it;
      // the wide lilt and gentle fall are a broadcaster's sing-song. Only a
      // shade of booth mic: a faint ring and the least grit, no growl and none
      // of the synthetic characters. He reads "Rats – Kings" as "versus".
      'chip vega': {
        sibyl: 'g53', sibylPitch: 1,   // David chose him by ear (2026-12-25), and the other men on air are built round him
        f0: 108, fshift: 0.96, speed: 1.76, ring: 0,
        oq: 0.6,
        jitter: 0.003, breath: 0.004,
        lilt: 0.22, decl: 0.2,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.5, sell: 0.15, f1: 1.03, bright: 1.04, vs: true,
      },
      // Chip's colour man, an old pitcher: lower and slower than Chip, a soft,
      // open, breathy voice with a smoker's wobble, a narrow lilt (he drawls,
      // he doesn't sing) and a long fall at the end of a thought.
      'dusty merriman': {
        sibyl: [['g53', 0.55], ['g48', 0.45]], sibylPitch: 0.98,
        f0: 96, fshift: 0.93, speed: 1.48, ring: 0,
        oq: 0.65,
        jitter: 0.005, breath: 0.006,
        lilt: 0.17, decl: 0.24,
        drive: 0, growl: 0.015, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.4, sell: 0, f1: 1.02, bright: 1, vs: true,
      },
      // Cluster Puck's play-by-play man: a tenor that rides up on a rush, quick
      // and pressed, the most lilt in the booth because hockey never stops; a
      // tight voice with a little edge and no breath to spare. Standard accent: 'nw' was too hard to follow at his pace (David 2026-12-10).
      'tug brennan': {
        sibyl: [['g53', 0.6], ['l8629', 0.4]], sibylPitch: 1,
        f0: 114, fshift: 1.0, speed: 1.87, ring: 0,
        oq: 0.56,
        jitter: 0.003, breath: 0.003,
        lilt: 0.26, decl: 0.18,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.55, sell: 0.2, f1: 1.04, bright: 1.06, vs: true,
      },
      // Tug's colour man, a big ex-defenceman who's been through the vat four
      // times: the deepest voice in either booth, a broad chest (long tract),
      // unhurried, flat in pitch, with a little gravel from the sub-harmonic.
      'rennie gault': {
        sibyl: [['g53', 0.55], ['g46', 0.45]], sibylPitch: 0.9,
        f0: 88, fshift: 0.9, speed: 1.5, ring: 0,
        oq: 0.62,
        jitter: 0.004, breath: 0.004,
        lilt: 0.16, decl: 0.22,
        drive: 0, growl: 0.03, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.45, sell: 0, f1: 1.02, bright: 1.02, vs: true,
      },
      // The Tonight Show's host: a talker, not a reader. A deep chest voice (David,
      // 2026-12-28: "more manly"; he was a light baritone at 114) at conversational
      // pace (slower than a rolled voice, which rushes), a wide lilt because he sells
      // every line, and a real fall at the end of one so the joke lands. Pressed, a
      // trace of growl and hardly any air, with full human variation: a man at a desk
      // late at night, not a booth. No mic colour at all.
      'john akerson': {
        sibyl: [['g14', 0.7], ['l4898', 0.3]], sibylPitch: 0.88,
        f0: 92, fshift: 0.94, speed: 1.52, ring: 0,
        oq: 0.57,
        jitter: 0.005, breath: 0.004,
        lilt: 0.21, decl: 0.23,
        drive: 0, growl: 0.02, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        vs: false,
      },
      // His announcer: rounder than John (a longer tract) and not as deep, pressed so
      // it carries, unhurried. Less lilt than John (he announces, he doesn't sell) but a
      // long, sure fall. A close studio mic (`mic`) and nothing synthetic.
      'graham mercer': {
        sibyl: [['g53', 0.6], ['g22', 0.4]], sibylPitch: 0.9,
        f0: 97, fshift: 0.93, speed: 1.45, ring: 0,
        oq: 0.58,
        jitter: 0.003, breath: 0.002,
        lilt: 0.19, decl: 0.22,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.6, sell: 0.1, f1: 1.04, bright: 1.05, vs: false,
      },
      // Cooking Shit and You're Not Gonna Believe This Shit. Ricky from Trailer
      // Park Boys crossed with every hick you know, and a bit dopey: a real voice, so
      // full human variation and no synthetic character (drive and buzz read as a
      // machine). Slower than a rolled voice (he drawls), an open, slack jaw (`f1`)
      // and a dull, soft source (`bright` under 1, a high open quotient) with air in
      // it: a mouth-breather. A sing-song lilt that trails off rather than landing
      // (a small `decl`), and a touch of fry from the sub-harmonic, not gravel.
      // The accent ('can') does the rest, Rickyisms and the odd "uh" included. No
      // mic: it's a laptop on a priest's WiFi.
      'neil mcmanistan': {
        sibyl: [['g46', 0.6], ['l8629', 0.4]], sibylPitch: 0.94,   // (g28, 40% of him until 2026-12-28, is a woman)
        f0: 112, fshift: 0.98, speed: 1.12, ring: 0,
        oq: 0.72,
        jitter: 0.009, breath: 0.014,
        lilt: 0.11, decl: 0.07,
        drive: 0, growl: 0.025, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0, sell: 0, f1: 1.07, bright: 0.9, vs: false,
        accent: 'can',
      },
      // Coldwater A.M.'s anchor. A bright, warm morning-TV woman: high pitch with
      // the tract shortened to match (fshift), a soft open source with some air
      // in it, and a wide sing-song lilt that sells every line. A light studio mic.
      'bijou pace': {
        sibyl: 'p297',
        f0: 212, fshift: 1.18, speed: 1.52, ring: 0,
        oq: 0.74,
        jitter: 0.004, breath: 0.012,
        lilt: 0.26, decl: 0.15,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.4, sell: 0.15, f1: 1.03, bright: 1.04, vs: false,
      },
      // The other desks get the booth treatment too: authored, so the dice can't hand
      // a presenter ring mod or grit. No drive, ring or character on any of them.
      // Raptor News's anchor: a big, pressed, sure baritone that sells outrage on
      // every line, hot in the mic.
      'brick hardline': {
        sibyl: [['g53', 0.6], ['l4788', 0.4]], sibylPitch: 0.88,
        f0: 100, fshift: 0.94, speed: 1.52, ring: 0,
        oq: 0.56,
        jitter: 0.003, breath: 0.002,
        lilt: 0.22, decl: 0.22,
        drive: 0, growl: 0.02, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.6, sell: 0.25, f1: 1.05, bright: 1.08, vs: false,
      },
      // His co-anchor: the pretty blonde, a high, bright newsreader voice, pressed and quick.
      'chastity vale': {
        sibyl: 'p339',
        f0: 238, fshift: 1.22, speed: 1.55, ring: 0,
        oq: 0.64,
        jitter: 0.003, breath: 0.004,
        lilt: 0.22, decl: 0.16,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.55, sell: 0.2, f1: 1.03, bright: 1.06, vs: false,
      },
      // The network's promo voice: the deepest, slowest read on the channel, all chest.
      'the voice of raptor': {
        sibyl: [['g53', 0.5], ['g46', 0.5]], sibylPitch: 0.91,
        f0: 82, fshift: 0.88, speed: 1.35, ring: 0,
        oq: 0.6,
        jitter: 0.003, breath: 0.002,
        lilt: 0.16, decl: 0.24,
        drive: 0, growl: 0.04, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.7, sell: 0.2, f1: 1.03, bright: 1.04, vs: false,
      },
      // DOOMCAST: an excited young man, high for a male voice, quick, with a
      // wide bouncing lilt and a floor of sell so every line sounds like good news.
      'dex rime': {
        sibyl: [['g53', 0.6], ['l374', 0.4]], sibylPitch: 1.06,
        f0: 142, fshift: 1.0, speed: 1.62, ring: 0,
        oq: 0.6,
        jitter: 0.004, breath: 0.003,
        lilt: 0.27, decl: 0.14,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.35, sell: 0.3, f1: 1.04, bright: 1.06, vs: false,
      },
      // Jackpot Protocol: a warm game-show host who believes in it.
      'marisa okoye': {
        sibyl: 'p318',
        f0: 188, fshift: 1.13, speed: 1.5, ring: 0,
        oq: 0.66,
        jitter: 0.004, breath: 0.006,
        lilt: 0.25, decl: 0.16,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.45, sell: 0.2, f1: 1.03, bright: 1.05, vs: false,
      },
      // The Last Lot: a shopping-channel pitchman, quick and bright, always selling.
      'emory vosk': {
        sibyl: [['g53', 0.6], ['g47', 0.4]], sibylPitch: 0.93,
        f0: 118, fshift: 0.98, speed: 1.6, ring: 0,
        oq: 0.58,
        jitter: 0.004, breath: 0.004,
        lilt: 0.25, decl: 0.17,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.5, sell: 0.3, f1: 1.04, bright: 1.06, vs: false,
      },
      // Coldwater A.M.'s other half: a flat, even reader of numbers.
      'hal dorn': {
        sibyl: [['g53', 0.6], ['g9', 0.4]], sibylPitch: 0.95,
        f0: 110, fshift: 0.97, speed: 1.48, ring: 0,
        oq: 0.58,
        jitter: 0.004, breath: 0.005,
        lilt: 0.15, decl: 0.2,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.4, sell: 0, f1: 1.02, bright: 1.05, vs: false,
      },
      // The Quiet Hour's CONTROL VOICE: slow, still and close on the mic, no sell.
      'leland vey': {
        sibyl: [['g53', 0.5], ['g14', 0.5]], sibylPitch: 0.9,
        f0: 94, fshift: 0.92, speed: 1.3, ring: 0,
        oq: 0.6,
        jitter: 0.002, breath: 0.004,
        lilt: 0.12, decl: 0.18,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.7, sell: 0, f1: 1, bright: 1.02, vs: false,
      },
      // The Clone Facility's dressing gantry, NIGEL (plugins/prologue gantrySays): North West English ('nw'),
      // fitted to James's recordings (David, 2026-12-05). (A warble was tried and dropped: it smeared the
      // words. David, 2026-12-03.)
      // speed 1.35: his rolled 1.73 ran his words together (Whisper word error 45% to 34% with the fixes beside it).
      'the dressing gantry': { accent: 'nw', speed: 1.35 },
      // The In Between's chrome attendant (docs/proposals/the-inbetween.md): a low man's voice at an ordinary pace,
      // close, with a hall round it. Near ORACLE's fitted natural voice (natural 1, no ring, no growl).
      // ⚠ Not under about 60 Hz: at 40, ORACLE's floor, every fall in a line was clipped flat on the floor and he
      // droned on one note (measured 40 to 42 Hz over three lines against David's recording's 73 to 110), which
      // read as a buzz rather than a deep man. f0 87 comes out at a median of about 83 Hz, David's own, moving
      // about as far as his does (tools/voice-fit, part3; David chose it 2026-11-30 over 64, 71 and 77). It was 89 until
      // 2026-12-22, by when it measured 85.
      'chrome attendant': {
        // (speed 1.0 was slow and he slurred: the dulled top, bright 0.8 with F4 and F5 pulled down and the shelf at
        // 8 dB, smeared his consonants. The fitted top back, and the pace of the station's other men)
        // Timbre fitted to David's Part 3 (fit-timbre.mjs, 16 lines, 2026-11-30): oq 0.65 with the shelf at 20 dB
        // scored 2.69 against 3.04 for oq 0.5 at 14 on spectrum, band periodicity and pulse. His own vowel targets
        // (fshift 1) bought only 0.04 more, so the tract stays. Still about 6 dB short of David over 5 kHz.
        // lilt 0.06 and speed 1.2 read flat: over 100 of VCTK's American men's sentences his pitch
        // spread 1.07 semitones to theirs 2.21 at 9.6 phones a second to their 14.3. 0.24 and 1.45
        // put him at 1.97, a statement ending at -2.85 to their -2.88, and 11.4 (David chose it
        // by ear, 2026-12-01). The pitch and the timbre above stay as he chose them on 11-30.
        // British (David, 2026-12-23). `sibyl` names his speaker for Realistic Voices, a deep Surrey man near the
        // fitted pitch, with the machine treatment below.
        accent: 'rp', sibyl: 'p254',
        f0: 87, fshift: 0.92, speed: 1.45, ring: 0,
        oq: 0.65,
        jitter: 0.003, breath: 0.005,
        lilt: 0.24, decl: 0.14,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0.6, sell: 0, f1: 1, bright: 1, vs: false,
        hpcDb: 20, lowHz: 220, lowDb: 2,
        verb: 0.3,
        // his scripted lines carry a mood and effort that lifted him a few semitones over the fitted pitch;
        // David wants every line at the depth he's fitted to, so a mood colours his delivery but not his register
        pitchMax: 1,
        // well over the station's other voices and the room's effects: he must be clearly heard (David, 2026-11-30).
        // 3 is the most the voice chain takes (audio-engine's `level` clamp); the hall is drier so it doesn't wash him out
        level: 3,
        // Machine treatment (David chose it by ear, 2026-12-03): the tract held 250 cents down for a bigger
        // body, a slow pitch drift, and a 6 Hz formant wobble.
        mods: [
          { id: 'big', type: 'seq', steps: [-1], rate: 1, to: [{ param: 'formant', amount: 250 }] },
          { id: 'drift', type: 'lfo', rate: 0.4, to: [{ param: 'pitch', amount: 25 }] },
          { id: 'wobble', type: 'lfo', rate: 6, to: [{ param: 'formant', amount: 150 }] },
        ],
      },
      // Cyd (the Echelon's owner, plugins/yacht OWNER_HANDLE): David's own voice, as the chrome attendant was fitted to
      // it (David's Part 3, 2026-11-30) at a median of about 83 Hz, but plain: no machine wobble, hall or boost.
      cyd: {
        f0: 89, fshift: 0.92, speed: 1.45, ring: 0,
        oq: 0.65,
        jitter: 0.003, breath: 0.005,
        lilt: 0.24, decl: 0.14,
        drive: 0, growl: 0, growl2: 0,
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        mic: 0, sell: 0, f1: 1, bright: 1, vs: false,
        hpcDb: 20, lowHz: 220, lowDb: 2,
        pitchMax: 1,
      },
    };
    // On air he's billed by his role, so a caption may name him either way.
    NAMED_VOICES['the control voice'] = NAMED_VOICES['control'] = NAMED_VOICES['leland vey'];

    // Where a voice sits on the spectrum, by the speaker's sex: a median pitch and tract
    // (fshift: the PH table is adult male formants), and how wide each spreads. Measured
    // adult speaking pitch is about 110Hz for men and 200 for women, each about two and
    // a half semitones either way, with female formants some 15% up. The spread is
    // logistic, not normal, so its tails are long: about one woman in fifty is deeper than
    // the middle, and one in twelve gets well toward it. She keeps her own tract, so she
    // still sounds like a woman. A man stops short of it (MALE_F0_MAX).
    // Anyone else ('other', 'nonbinary', 'none') sits in the middle and spreads wider.
    const VOICE_SPECTRUM = {
      female: { f0: 200, st: 2.4, ft: 1.12, ftSd: 0.035, oq: [0.58, 0.68, 0.78, 0.78] },
      male:   { f0: 110, st: 2.4, ft: 0.96, ftSd: 0.035, oq: [0.48, 0.58, 0.68, 0.78], declK: 1.35 },
      other:  { f0: 148, st: 3.6, ft: 1.04, ftSd: 0.05,  oq: [0.48, 0.58, 0.68, 0.78], declK: 1.15 },
    };
    // A man's voice stops here, whatever he rolled: the tail put one in fifty of them where a woman's voice sits, and
    // David wants every man heard as one (2026-12-27). A deep woman is still let through: her tract is a woman's.
    const MALE_F0_MAX = 140;
    // A uniform draw to a logistic deviate scaled to unit sd.
    const logisticZ = u => { const p = Math.max(0.001, Math.min(0.999, u)); return 0.5513 * Math.log(p / (1 - p)); };

    // `sex` ('female', 'male', anything else for the middle) places the voice; without
    // one the name's own coin picks a side, as it always did.
    // A rolled voice's inherent length per phone (`durs`, a factor on PH's `d`), from pairing
    // each phone with the same phone in the same sentence read by VCTK's American speakers
    // (250 lines, mid-phrase tokens, each line's tempo taken out; 2026-12-01). Three quarters
    // of each gap, held to 0.75-1.35, since MFA's 30 ms floor flatters the shortest sounds.
    // SH (30 tokens) takes the sibilants' factor; K is pushed further as it reaches only the closure.
    // UW is left out: its tokens were mostly "you", "who", "do" and "too", which readers clip,
    // and its 0.87 made "stupid" "stuhpd".
    // Vowels take half of theirs (the square root): the whole of it evened vowel lengths out
    // (varco 40 to 36, nPVI 49 to 43, against VCTK's 46 and 52) while it matched each median.
    // Fitted and cast voices carry their own `durs` and never read this.
    const ROLL_DURS = {"AA":0.97,"AO":0.97,"AX":1.02,"AY":0.94,"B":1.05,"D":1.04,"DH":0.88,"DT":1.17,"EH":0.93,"ER":0.96,"EY":0.94,"F":1.3,"G":1.05,"HH":1.23,"IY":0.98,"JH":0.88,"K":0.82,"L":1.07,"M":1.05,"N":0.96,"NG":1.12,"OW":0.91,"P":1.06,"R":0.91,"S":1.28,"SH":1.25,"T":0.89,"V":0.96,"W":0.95,"Y":1.35,"Z":1.06};
    // `opt.blend` on speak(): { seed, sex, voice, k } mixes another voice into this one by k
    // (0 none, 1 all of it), as Kokoro mixes its voices by averaging them: kin who sound
    // related, or a voice pulled toward a mood's. Pitch, tract, speed and pitch movement go by
    // ratio, the rest straight; anything not a number stays the first voice's.
    const BLEND_LOG = new Set(['f0', 'fshift', 'speed']);
    const BLEND_LIN = ['ring', 'oq', 'jitter', 'breath', 'lilt', 'decl', 'drive', 'growl', 'base'];
    function blendVoice(V, b) {
      const k = Math.max(0, Math.min(1, +(b && b.k) || 0));
      if (!k) return V;
      const W = Object.assign(voiceFromName(b.seed || '', b.sex), b.voice || null), out = Object.assign({}, V);
      for (const f of BLEND_LOG) if (V[f] > 0 && W[f] > 0) out[f] = V[f] * (W[f] / V[f]) ** k;
      for (const f of BLEND_LIN) if (typeof V[f] === 'number' && typeof W[f] === 'number') out[f] = V[f] + (W[f] - V[f]) * k;
      return out;
    }
    function voiceFromName(name, sex){
      const r = mulberry32(hashName(name)); const pick = arr => arr[Math.floor(r()*arr.length)];
      const named = NAMED_VOICES[(name||'').toLowerCase().trim()];
      const high = r() < 0.5;
      const S = VOICE_SPECTRUM[sex === 'female' || sex === 'male' ? sex : sex ? 'other' : high ? 'female' : 'male'];
      const zP = logisticZ(r());
      // Half the ringing voices ring at half depth (David, 2026-12-07): its own hash, so no other roll moved.
      const ringK = mulberry32(hashName((name || '') + '|ring'))() < 0.5 ? 0.5 : 1;
      return Object.assign({
        f0:     Math.max(75, Math.min(sex === 'male' ? MALE_F0_MAX : 290, S.f0 * 2 ** (S.st * zP / 12))),
        // a higher voice tends to a smaller tract, loosely
        fshift: S.ft * (1 + S.ftSd * (0.35 * zP + 0.94 * logisticZ(r()))),
        // speed, lilt and decl centre on the VCTK-fitted voices (data/voice/natural-*.json: 1.616,
        // 0.244, 0.158). The old 1.24-1.48 and 0.05-0.10 left every NPC about 20% slower and half as
        // varied in pitch as VCTK's American speakers (2026-12-01). Same draws, so nobody's other
        // rolls moved; each voice keeps its place inside the range.
        speed:  1.45+r()*0.30,
        ring:   r()<0.25 ? (0.10+r()*0.22) * ringK : r()*0.06,
        // open quotient, see glottalWave(); women's voices run breathier on average
        oq:     pick(S.oq),
        jitter: 0.004+r()*0.016,
        // Breath runs continuously, so two thirds of voices get none.
        breath: r() < 0.34 ? 0.010 + r()*0.014 : 0,
        lilt:   0.17+r()*0.13,   // how far F0 moves on a stressed vowel
        // a man's falls further: rolled men fell 2.6 semitones over a line to VCTK's American men's 5.3,
        // where the women already matched (`declK`, VOICE_SPECTRUM)
        decl:   (0.13+r()*0.06) * (S.declK ?? 1),   // phrase-final declination (pitch falls as breath goes)
        // ⚠ EVERYTHING NEW GOES AT THE BOTTOM: a field inserted above shifts every
        // later draw and silently renames every narrator.
        //
        // drive: transmission grit (clipping); two thirds get none.
        drive:  r() < 0.34 ? 0.10 + r()*0.22 : 0,
        // growl: a rare sub-harmonic at F0/2 (period doubling), not jitter.
        growl:  r() < 0.14 ? 0.03 + r()*0.06 : 0,
        // Not rolled (no draws). `natural` 0-1 scales human variation toward none
        // and never touches a segmental cue. `steps` rounds pitch to semitones.
        // Character: `buzz` impulse-train source, `rmod` ring mod at `rmodHz`,
        // `crush` bit depth and rate.
        natural: 1, steps: 0, buzz: 0, rmod: 0, rmodHz: 30, crush: 0,
        // Not rolled. `mic` 0-1: a broadcast mic chain (proximity bass, presence,
        // hard compression). `sell` 0-1: a floor under every line's excitement,
        // so an announcer announces even an unmarked line.
        mic: 0, sell: 0,
        // `f1` and `bright` (1 = none): a projected voice at rest.
        f1: 1, bright: 1,
        // How far this voice takes the base vowels (BASE_VOWELS), 0.3 to 1: a city where
        // everyone has some of the accent and nobody has quite the same amount. Its own
        // hash, so adding it moved none of the other rolls.
        base: 0.3 + 0.7 * mulberry32(hashName((name || '') + '|base'))(),
      }, named || null);
    }

    // ⚠ Segment timing has ONE definition for two callers (the speak loop and
    // estimateDuration). The broadcast hold is fitted to the estimate, so never
    // mirror a rule by hand.
    // ctx: { nxtCode, nxt, prevCode, stress, shout, wordScale, speed, fin }
    //
    // Per index: the break ending its phrase's final rhyme ('' end of run), else null.
    function rhymeBreaks(phon) {
      const out = new Array(phon.length);
      let cur = '';
      for (let j = phon.length - 1; j >= 0; j--) {
        out[j] = cur;
        const c = phon[j];
        if (VOWELS.has(c)) cur = null;
        else if (isBreak(c)) cur = c;
      }
      return out;
    }
    // Per index: the break that ends its word, for the stressed vowel of a phrase's
    // last word when that vowel isn't already in the final rhyme ("BEAUtiful.").
    // Final lengthening reaches back to the word's main stress, not just its last rhyme.
    function stressBreaks(phon, fins) {
      const out = new Array(phon.length).fill(null);
      let stressed = false, last = -1;
      for (let i = 0; i < phon.length; i++) {
        const c = phon[i];
        if (c === '*' || c === '!') { stressed = true; continue; }
        if (isMark(c)) continue;
        if (c === '_') { last = -1; stressed = false; continue; }
        if (isBreak(c)) { if (last >= 0 && fins[last] == null) out[last] = c; last = -1; stressed = false; continue; }
        if (!VOWELS.has(c)) continue;
        if (stressed) last = i;
        stressed = false;
      }
      if (last >= 0 && fins[last] == null) out[last] = '';
      return out;
    }
    // Whether the word from i on carries a stress mark: a content word does, a deaccented function word doesn't.
    function strongFrom(phon, i) {
      for (let j = i; j < phon.length && !isGap(phon[j]); j++) if (phon[j] === '*' || phon[j] === '!') return true;
      return false;
    }
    function sylFrom(phon, i) {
      let n = 0;
      for (let j = i; j < phon.length; j++) {
        const c = phon[j];
        if (isGap(c)) break;
        if (VOWELS.has(c)) n++;
      }
      return n;
    }
    // Per index: how many unstressed vowels share its foot (a stressed vowel up
    // to the next one; a break starts a new foot). Stress-timed rhythm squeezes
    // a long foot, so "the CAT" and "the CATalogue" reach the next beat together.
    function footSizes(phon) {
      const out = new Array(phon.length).fill(0), start = [];
      let foot = 0, n = 0, stressed = false;
      const close = to => { for (let j = foot; j < to; j++) out[j] = n; };
      for (let i = 0; i < phon.length; i++) {
        const c = phon[i];
        if (c === '*' || c === '!') { stressed = true; continue; }
        if (isMark(c)) continue;
        if (isBreak(c)) { close(i); foot = i; n = 0; continue; }
        if (!VOWELS.has(c)) continue;
        if (stressed) { close(i); foot = i; n = 0; } else n++;
        stressed = false;
      }
      close(phon.length);
      return out;
    }
    // Per index: how far through its phrase (by vowels, 0..1; -1 in a phrase under
    // four syllables), and whether it sits inside parentheses.
    function phraseShape(phon) {
      const pos = new Array(phon.length).fill(-1), aside = new Array(phon.length).fill(false);
      let from = 0, inAside = false;
      const close = to => {
        let n = 0; for (let j = from; j < to; j++) if (VOWELS.has(phon[j])) n++;
        if (n >= 4) { let k = 0; for (let j = from; j < to; j++) { pos[j] = k / n; if (VOWELS.has(phon[j])) k++; } }
      };
      for (let i = 0; i < phon.length; i++) {
        const c = phon[i];
        if (c === '_PO') inAside = true;
        else if (c === '_PC' || isTerm(c)) inAside = false;
        else aside[i] = inAside;
        if (isBreak(c)) { close(i); from = i + 1; }
      }
      close(phon.length);
      return { pos, aside };
    }
    const footScale = (n, stressed) => n < 1 ? 1
      : stressed ? 1 / (1 + 0.04 * n) : 1 / (1 + 0.07 * (n - 1));
    // Per index: a vowel whose syllable closes on a sonorant then a voiceless
    // obstruent ("bent", "belt", "camp"). Both are clipped, vowel and sonorant.
    const SON_CLIP = new Set(['M', 'N', 'NG', 'L', 'R']);
    function sonorantClips(phon) {
      const out = new Array(phon.length).fill(false);
      const at = i => { while (isMark(phon[i])) i++; return i; };
      for (let i = 0; i < phon.length; i++) {
        if (!VOWELS.has(phon[i])) continue;
        const a = at(i + 1); if (!SON_CLIP.has(phon[a])) continue;
        const b = PH[phon[at(a + 1)]];
        if (b && (b.t === 'F' || b.t === 'S') && !b.vd) out[i] = true;
      }
      return out;
    }
    // Polysyllabic shortening, flattening out.
    const sylScale = n => 1 / (1 + 0.062 * Math.max(0, n - 1));
    // Per index: a performing voice runs at its line's main word. Each phrase speeds up
    // through the syllables before its nucleus (the held '^', else the light '+', else
    // its last stress mark) by up to `rush` just before it; the nucleus and what follows
    // keep their pace. null when there's no rush. Split at terminal pauses, as speak()'s
    // phrases are, so a phrase estimated alone gets the same factors.
    function tempoShape(phon, rush) {
      if (!(rush > 0)) return null;
      const out = new Array(phon.length).fill(1);
      let from = 0;
      const close = to => {
        let nuc = -1;
        for (let j = from; j < to; j++) if (phon[j] === '^' || phon[j] === '+') nuc = j;
        if (nuc < 0) for (let j = from; j < to; j++) if (phon[j] === '*' || phon[j] === '!') nuc = j;
        if (nuc < 0) return;
        let n = 0; for (let j = from; j < nuc; j++) if (VOWELS.has(phon[j])) n++;
        if (n < 3) return;
        let k = 0;
        for (let j = from; j < nuc; j++) { if (VOWELS.has(phon[j])) k++; out[j] = 1 - rush * k / n; }
      };
      for (let i = 0; i < phon.length; i++) if (isTerm(phon[i])) { close(i); from = i + 1; }
      close(phon.length);
      return out;
    }
    // Per index: how far a sound strays from its rule length, as a factor; null when `k` is 0.
    // David's vowels left about ±23% (log) of their length unexplained by any context the rules
    // use, measured where two independent alignments agree (Part 3, DTW and MFA, 2026-12-18),
    // against the voice's ±10%. It came in three parts: each phrase its own pace (±10%), each
    // word a little (±8%), and inside a word one syllable taking time from the next (±19%, summing
    // to nothing over the word, so the word keeps its length). `k` 1 is his. Hashed off the phrase's
    // phones, so a line is said the same way every time and a phrase estimated alone matches.
    const VARY_LINE = 0.10, VARY_WORD = 0.08, VARY_SYL = 0.19;
    function durVaryShape(phon, k) {
      if (!(k > 0)) return null;
      const out = new Array(phon.length).fill(1);
      const z = (seed, n) => {   // a standard normal from the hash, held to ±2.5
        const a = ((hashName(seed + '|' + n) % 100000) + 0.5) / 100000, b = ((hashName(n + '|' + seed) % 100000) + 0.5) / 100000;
        return Math.max(-2.5, Math.min(2.5, Math.sqrt(-2 * Math.log(a)) * Math.cos(2 * Math.PI * b)));
      };
      // each factor over its mean (a log-normal's is exp(s²/2)), so the voice keeps its pace
      const ln = s => Math.exp(-0.5 * (k * s) ** 2);
      let from = 0;
      const close = to => {
        const seed = phon.slice(from, to).join(' ');
        if (!seed) return;
        const line = Math.exp(k * VARY_LINE * z(seed, 'line')) * ln(VARY_LINE);
        let w = 0, v = 0, word = [];
        const endWord = () => {
          if (!word.length) return;
          const wk = Math.exp(k * VARY_WORD * z(seed, 'w' + w)) * ln(VARY_WORD);
          const vs = word.filter(j => VOWELS.has(phon[j]));
          const zs = vs.map(j => z(seed, 'v' + (v++)));
          const m = zs.length > 1 ? zs.reduce((s, x) => s + x, 0) / zs.length : 0;
          const sc = zs.length > 1 ? Math.sqrt(zs.length / (zs.length - 1)) : 1;
          for (const j of word) out[j] = line * wk;
          vs.forEach((j, n) => { out[j] *= Math.exp(k * VARY_SYL * (zs[n] - m) * sc) * ln(VARY_SYL); });
          word = []; w++;
        };
        for (let j = from; j < to; j++) { if (isGap(phon[j])) endWord(); else if (PH[phon[j]]) word.push(j); }
        endWord();
      };
      for (let i = 0; i < phon.length; i++) if (isTerm(phon[i])) { close(i); from = i + 1; }
      close(phon.length);
      return out;
    }

    // A sound's minimum as a share of its inherent length, per type, from the ratios in
    // Klatt's (1979) table: nasals barely compress, /h/ almost vanishes.
    const MIN_SHARE = { V: 0.4, N: 0.8, L: 0.5, F: 0.55, S: 0.6, H: 0.25 };
    function segmentDuration(p, code, ctx) {
      // `durs`: a fitted voice's own inherent length per phone, as a factor on PH's `d`
      // (tools/voice-fit/fit-durations.mjs). The rules below apply to it unchanged.
      const own = (ctx.durs && ctx.durs[code]) || 1;
      let dur = Math.max(0.03, (p.d * own / 1000) / ctx.speed);
      // `natural` evens prosodic timing only (ev); segmental cues and pauses stay.
      const nat = ctx.nat ?? 1, ev = nat === 1 ? (k => k) : (k => 1 + (k - 1) * nat);
      // Phrase-final lengthening of the whole last rhyme, scaled by the break's weight.
      const fin = ctx.fin;
      // `final` scales the lengthening (1 is Klatt's; a fitted voice can read with less).
      let fk = ctx.final ?? 1;
      // Lengthening is greatest on the very last syllable, stressed or not (Turk and
      // Shattuck-Hufnagel 2007). David stretched an unstressed last vowel (the "-ute" of
      // "minute.") 1.67 times and a stressed one 1.17; one `final` pooled them. A voice's
      // `finalU` scales the unstressed, unreduced one apart (a schwa barely lengthens).
      if (ctx.finalU != null && p.t === 'V' && !ctx.stress && code !== 'AX') fk = ctx.finalU;
      if (fin != null && p.t !== 'P') {
        // `finalCoda`: the consonants after the last vowel of a sentence stretch further still
        // (a voice's own; 1 is none). VCTK's readers held them about 1.6 times ORACLE's.
        if (!fin || isTerm(fin)) dur *= ev((1 + 0.30 * fk) * (p.t !== 'V' && ctx.finalCoda ? ctx.finalCoda : 1));
        else if (PH[fin].minor) dur *= ev(1 + 0.08 * fk);
        else if (isBreak(fin)) dur *= ev(1 + 0.18 * fk);
      }
      const sfin = ctx.sfin;
      if (sfin != null && p.t === 'V') {
        if (!sfin || isTerm(sfin)) dur *= ev(1.15);
        else if (!PH[sfin].minor) dur *= ev(1.07);
      }
      // Post-vocalic /r/ and dark /l/ need time, or they aren't heard ("goal" as "go").
      if (code === 'R' && VOWELS.has(ctx.prevCode) && !(ctx.nxt && ctx.nxt.t === 'V')) dur *= 1.35;
      if (code === 'L' && VOWELS.has(ctx.prevCode) && !(ctx.nxt && ctx.nxt.t === 'V')) dur *= 1.3;
      // ... and the sonorant itself is clipped before a voiceless obstruent.
      if (SON_CLIP.has(code) && VOWELS.has(ctx.prevCode) && ctx.nxt && (ctx.nxt.t === 'F' || ctx.nxt.t === 'S') && !ctx.nxt.vd) dur *= 0.8;
      // Klatt rule 10, softened: a consonant in a cluster is shorter ("sprint", "texts").
      if (p.t !== 'V' && p.t !== 'P') {
        const isC = q => q && q.t !== 'V' && q.t !== 'P';
        const n = (isC(PH[ctx.prevCode]) ? 1 : 0) + (isC(ctx.nxt) ? 1 : 0);
        if (n) dur *= ev(n === 2 ? 0.8 : 0.88);
      }
      if (p.t === 'V') {
        dur *= ev(ctx.wordScale);
        // A primary-stressed vowel shortens in a longer word where its unstressed neighbours don't:
        // David's was 0.73 of a one-syllable word's and his stressed over unstressed in a word 1.24,
        // the voice's 0.91 and 1.50 with `wordScale` alone (Part 3 by MFA, 2026-12-18).
        if (ctx.polyStress > 0 && ctx.stress === 1 && ctx.wordSyl > 1) dur *= ev(1 / (1 + ctx.polyStress * Math.min(3, ctx.wordSyl - 1)));
        // A content word's vowels, stressed or not, are longer than a function word's beyond what
        // stress gives them: David's ran 1.69 times a function word's, the voice's 1.52 (Part 3 by
        // MFA, 2026-12-18). Content longer and function shorter, so the pace holds.
        if (ctx.wordClass > 0) dur *= ev(ctx.wordCon ? 1 + 0.06 * ctx.wordClass : 1 - 0.05 * ctx.wordClass);
        // AX is already reduced: don't shorten it again.
        const sl = TUNING.stressLen * (ctx.stressLen ?? 1);
        dur *= ev(ctx.stress === 2 ? 1 + (ctx.shout ? 1.15 : 0.65) * TUNING.emphasis
             : ctx.stress ? 1 + 0.12 * sl
             // a secondary stress isn't shortened as unstressed (Klatt 1979 counts it stressed)
             : ctx.sec && p.t === 'V' ? 1 - (1 - Math.max(0.5, 1 - 0.2 * sl)) * (1 - TUNING.secondary)
             : (code === 'AX' ? 1 : Math.max(0.5, 1 - 0.2 * sl)));
        // Postvocalic context (Klatt rule 9, "bad" vs "bat"): full effect when stressed
        // or phrase-final, half elsewhere. AX only ever lengthens.
        const n = ctx.nxt;
        if (n && (n.t === 'F' || n.t === 'S' || n.t === 'H' || n.t === 'N')) {
          let k = n.t === 'N' ? 0.92 : n.t === 'H' ? 0.85
            : n.flapT ? 1.05 : (n.t === 'S' || n.stopFirst) ? (n.vd ? 1.20 : 0.80) : (n.vd ? 1.30 : 0.90);
          if (code === 'AX') k = Math.max(1, k);
          const w = 0.75 + ((ctx.stress || ctx.fin != null ? 1 : 0.5) - 0.75) * nat;
          dur *= 1 + (k - 1) * w;
        }
        if (ctx.sonClip) {
          // Pre-fortis clipping reaches through a sonorant: "bent" shorter than "bend".
          dur *= 1 + (0.88 - 1) * (0.75 + ((ctx.stress || ctx.fin != null ? 1 : 0.5) - 0.75) * nat);
        }
        if (ctx.foot) dur *= ev(footScale(ctx.foot, !!ctx.stress));
        if (ctx.held && ctx.hold) dur *= ev(ctx.hold);
      }
      // A drawn-out sound: the letter count sets the length.
      if (ctx.long && (p.t === 'V' || p.t === 'N' || p.t === 'L' || p.t === 'F')) {
        const n = ctx.long, v = p.t === 'V';
        const held = (v ? LONG_V0 + LONG_V * (n - 1) : LONG_C0 + LONG_C * (n - 1)) * (ctx.longK || 1);
        dur = Math.max(dur, Math.min(v ? LONG_V_MAX : LONG_C_MAX, held));
      }
      if (p.t !== 'P') {
        // Quicker through the middle of a phrase; the ends keep their pace.
        if (ctx.pos >= 0) dur *= ev(1 - 0.07 * Math.sin(Math.PI * ctx.pos));
        if (ctx.aside) dur *= ev(0.9);
        // a performing voice's run at the nucleus (tempoShape)
        if (ctx.tempo && ctx.tempo !== 1) dur *= ctx.tempo;
        // the token's own stray from its rule length (durVaryShape)
        if (ctx.vary && ctx.vary !== 1) dur *= ev(ctx.vary);
        // the vowel a call lands on is long enough to climb on, however short it is said plainly ("in the net!")
        if (ctx.held && ctx.hold && !ctx.long) dur = Math.min(HELD_MAX, Math.max(dur, HELD_S * Math.min(1, (ctx.hold - 1) / 1.2)));
        else if (p.t === 'V' && ctx.stress === 2 && ctx.hold > 1.4 && !ctx.long) dur = Math.max(dur, HIT_S);
      }
      // Klatt's incompressibility (1979): DUR = (INH - MIN) * k + MIN. Shortening rules
      // reach only the part above the minimum, so stacked rules (cluster, unstressed,
      // mid-phrase) can't crush a sound to nothing. A drawn-out sound is left alone.
      if (p.t !== 'P' && !ctx.long && TUNING.minDur > 0) {
        const inh = Math.max(0.03, (p.d * own / 1000) / ctx.speed), k = dur / inh;
        if (k < 1) dur = Math.max(dur, inh * (k + (MIN_SHARE[p.t] ?? 0.5) * (1 - k) * TUNING.minDur));
      }
      if (p.t === 'P' && code !== '_' && ctx.pause) dur *= ctx.pause;
      if (p.t === 'P' && ctx.gap) dur *= 1 + (ctx.gap - 1) * (ctx.nat ?? 1);
      if (p.t !== 'P' && ctx.quick) dur *= 1 + (0.78 - 1) * (ctx.nat ?? 1);   // a filler, said quick
      // A word that starts on a vowel takes the consonant before it as its onset ("in a" said
      // "i-na"), so the word gap there is cut to TUNING.resyl of its length (docs/proposals/oracle-clarity.md).
      if (code === '_' && TUNING.resyl !== 1 && ctx.nxt && ctx.nxt.t === 'V' && PH[ctx.prevCode] && 'NFSL'.includes(PH[ctx.prevCode].t)) dur *= TUNING.resyl;
      return dur;
    }

    // Per index: how much longer or shorter a written break is than its table length.
    // A break after a long phrase is longer (a breath's worth) and after a short one
    // shorter, so "Yes, sir." doesn't stop like a paragraph does; and each gets a few
    // percent either way, hashed off the words before it, so the pacing isn't a metronome
    // but a line says it the same way every time.
    function pauseShape(phon) {
      const out = new Array(phon.length).fill(0);
      let n = 0, from = 0;
      for (let i = 0; i < phon.length; i++) {
        const c = phon[i];
        if (VOWELS.has(c)) { n++; continue; }
        if (!isBreak(c) || PH[c].minor) continue;
        const len = Math.max(0.85, Math.min(1.25, 0.8 + 0.04 * n));
        const wob = ((hashName(phon.slice(from, i).join(' ')) % 1000) / 1000 - 0.5) * 0.16;
        out[i] = len * (1 + wob);
        n = 0; from = i + 1;
      }
      return out;
    }

    // Per index: true from a '=' filler mark up to the next juncture or break.
    function quickShape(phon) {
      const out = new Array(phon.length).fill(false);
      let on = false;
      for (let i = 0; i < phon.length; i++) {
        const c = phon[i];
        if (c === '=') { on = true; continue; }
        if (isGap(c)) on = false;
        out[i] = on;
      }
      return out;
    }

    // Which stops are released though another stop follows: in an emphasised word ('!'), a stop before the word's last
    // stop ("PERFECT", "ACT"), so the K is heard and the word doesn't end on a lone T (the In Between's attendant,
    // David 2026-12-01). True at the index of the first stop.
    function emphReleases(phon) {
      const out = new Array(phon.length).fill(false);
      let w0 = 0;
      for (let i = 0; i <= phon.length; i++) {
        if (i < phon.length && !isGap(phon[i])) continue;
        if (phon.slice(w0, i).includes('!')) {
          const segs = []; for (let k = w0; k < i; k++) if (PH[phon[k]]) segs.push(k);
          const a = segs[segs.length - 2], b = segs[segs.length - 1];
          if (a != null && PH[phon[a]].t === 'S' && PH[phon[b]].t === 'S') out[a] = true;
        }
        w0 = i + 1;
      }
      return out;
    }
    function stopTiming(p, ctx) {
      const unreleased = !!(p.gq || (ctx.nxt && ctx.nxt.t === 'S' && !ctx.rel));
      let asp = (p.asp || 0)/1000/ctx.speed;
      if (ctx.prevCode === 'S') asp *= 0.15;                      // unaspirated after /s/
      else if (ctx.nxt && ctx.nxt.t === 'L') asp *= 0.5;          // fricated into a liquid
      // word-final: soft, tapered release
      else if (!ctx.nxt || ctx.nxt.t === 'P') asp *= 0.4 * TUNING.finalTaper;
      // VOT follows stress (Klatt 1975): longer into a stressed vowel, shorter into an
      // unstressed one. Not after /s/, which has none to stretch.
      else if (ctx.nxt && ctx.nxt.t === 'V') asp *= ctx.nxtStress ? 1.15 : 0.75;
      return { unreleased, asp };
    }

    // Total duration (s) of a run. ⚠ Only sums segmentDuration/stopTiming; never
    // reimplement a rule here. `dl` is deliveryFor's result.
    // `out`, if given, takes each phoneme's start as the line would lay it down ({ p, at }, seconds), the
    // shape of speak()'s `opt.trace`, so phonemize() can give a timeline without sounding anything.
    function estimateDuration(phon, speed, shout, dl, out) {
      let t = 0.08, stress = 0, sec = false, prevCode = null, held = false, long = 0;
      let wordSyl = sylFrom(phon, 0), wordScale = sylScale(wordSyl), wordCon = strongFrom(phon, 0);
      const fins = rhymeBreaks(phon), sfins = stressBreaks(phon, fins), gaps = pauseShape(phon), quick = quickShape(phon), feet = footSizes(phon), clips = sonorantClips(phon), shape = phraseShape(phon);
      const tempo = tempoShape(phon, dl && dl.rush), rels = emphReleases(phon), vary = durVaryShape(phon, dl && dl.durVary);
      for (let i = 0; i < phon.length; i++) {
        const code = phon[i];
        if (code === '^') { held = true; continue; }
        if (isLong(code)) { long = +code.slice(1) || 0; continue; }
        if (code === '=') continue;
        if (code === '~') { sec = true; continue; }
        if (isMark(code)) { stress = code === '!' ? 2 : 1; continue; }
        const p = PH[code]; if (!p) continue;
        let j = i + 1; while (isMark(phon[j])) j++;
        const nxtCode = phon[j], nxt = PH[nxtCode];
        if (p.t === 'P') { wordSyl = sylFrom(phon, i + 1); wordScale = sylScale(wordSyl); wordCon = strongFrom(phon, i + 1); }
        const ctx = { rel: rels[i], nxtCode, nxt, nxtStress: phon.slice(i + 1, j).some(c => c === '*' || c === '!'), prevCode, stress, sec, shout, wordScale, wordSyl, speed, held, hold: dl && dl.hold, pause: dl && dl.pause, durs: dl && dl.durs, final: dl && dl.final, finalU: dl && dl.finalU, polyStress: dl && dl.polyStress, wordCon, wordClass: dl && dl.wordClass, finalCoda: dl && dl.finalCoda, stressLen: dl && dl.stressLen, long, longK: dl && dl.longK, nat: dl && dl.nat, fin: fins[i], sfin: sfins[i], gap: gaps[i], quick: quick[i], foot: feet[i], sonClip: clips[i], pos: shape.pos[i], aside: shape.aside[i], tempo: tempo ? tempo[i] : 1, vary: vary ? vary[i] : 1 };
        const dur = segmentDuration(p, code, ctx);
        if (out) out.push({ p: code, at: t });
        long = 0;
        if (p.t === 'V') { stress = 0; sec = false; held = false; }
        if (p.t === 'F' && p.stopFirst) t += AFFRICATE_CLOSURE;
        if (p.t === 'S') {
          const { unreleased, asp } = stopTiming(p, ctx);
          t += dur * 0.6 * (p.vd ? 1 : (dl && dl.closeK) || TUNING.closeK) + (unreleased ? 0.02 : (p.bd ?? 20) / 1000 + asp);
        } else {
          t += dur;
        }
        if (code !== '_') prevCode = code;
      }
      return t;
    }

    // Glottal source: a differentiated Rosenberg pulse (lip radiation), DFT'd into
    // a PeriodicWave once per voice. Open quotient: ~0.8 breathy, ~0.45 pressed.
    const _waveCache = new Map();
    // `buzz` mixes in a flat impulse train, RMS-matched and rescaled to the level
    // the normalised pulse alone would have.
    const BUZZ_TRIM_DB = 3;
    function glottalWave(ctx, oq, buzz = 0){
      buzz = Math.max(0, Math.min(1, +buzz || 0));
      if (buzz > 0) {
        const bkey = oq.toFixed(2) + '/' + buzz.toFixed(2);
        if (_waveCache.has(bkey)) return _waveCache.get(bkey);
        const H = 48, N = 1024;
        const real = new Float32Array(H + 1), imag = new Float32Array(H + 1);
        const g = glottalCoeffs(oq);
        let eg = 0; for (let h = 1; h <= H; h++) eg += g.real[h] ** 2 + g.imag[h] ** 2;
        const flat = Math.sqrt(eg / H);
        for (let h = 1; h <= H; h++) { real[h] = (1 - buzz) * g.real[h] + buzz * flat; imag[h] = (1 - buzz) * g.imag[h]; }
        let pk = 0, em = 0;
        for (let i = 0; i < N; i++) {
          let v = 0; const a = 2 * Math.PI * i / N;
          for (let h = 1; h <= H; h++) v += g.real[h] * Math.cos(h * a) + g.imag[h] * Math.sin(h * a);
          pk = Math.max(pk, Math.abs(v));
        }
        for (let h = 1; h <= H; h++) em += real[h] ** 2 + imag[h] ** 2;
        // a flat source is ~3 dB louder through the bank; trim in proportion
        const k = Math.sqrt(eg / Math.max(1e-12, em)) / Math.max(1e-9, pk) * 10 ** (-BUZZ_TRIM_DB * buzz / 20);
        for (let h = 1; h <= H; h++) { real[h] *= k; imag[h] *= k; }
        const bw = ctx.createPeriodicWave(real, imag, { disableNormalization: true });
        _waveCache.set(bkey, bw);
        return bw;
      }
      const key = oq.toFixed(2);
      let w = _waveCache.get(key);
      if (w) return w;
      const { real, imag } = glottalCoeffs(oq);
      w = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
      _waveCache.set(key, w);
      return w;
    }
    // The pulse's 48 harmonics, as PeriodicWave coefficients.
    function glottalCoeffs(oq){
      const N = 512, H = 48;
      const T1 = oq * 0.62, T2 = oq * 0.38;      // opening and closing phases
      const g = new Float32Array(N);
      for (let i = 0; i < N; i++) {
        const x = i / N;
        if (x < T1)            g[i] = 0.5 * (1 - Math.cos(Math.PI * x / T1));
        else if (x < T1 + T2)  g[i] = Math.cos(Math.PI * (x - T1) / (2 * T2));
        else                   g[i] = 0;
      }
      // circular derivative keeps the closure discontinuity
      const d = new Float32Array(N);
      for (let i = 0; i < N; i++) d[i] = g[i] - g[(i + N - 1) % N];
      const real = new Float32Array(H + 1), imag = new Float32Array(H + 1);
      for (let h = 1; h <= H; h++) {
        let re = 0, im = 0;
        for (let i = 0; i < N; i++) {
          const a = 2 * Math.PI * h * i / N;
          re += d[i] * Math.cos(a); im -= d[i] * Math.sin(a);
        }
        real[h] = (2 / N) * re; imag[h] = (2 / N) * im;
      }
      return { real, imag };
    }

    // Pink speech noise (Kellett's filter), in its OWN buffer: pinking the shared
    // getNoiseBuffer() would re-voice every other sound.
    let _speechNoise = null;
    function speechNoise(ctx){
      if (_speechNoise) return _speechNoise;
      const n = ctx.sampleRate * 2;
      const buf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = buf.getChannelData(0);
      let b0=0,b1=0,b2=0,b3=0,b4=0,b5=0,b6=0;
      for (let i = 0; i < n; i++) {
        const w = Math.random()*2 - 1;
        b0 = 0.99886*b0 + w*0.0555179;  b1 = 0.99332*b1 + w*0.0750759;
        b2 = 0.96900*b2 + w*0.1538520;  b3 = 0.86650*b3 + w*0.3104856;
        b4 = 0.55000*b4 + w*0.5329522;  b5 = -0.7616*b5 - w*0.0168980;
        d[i] = b0+b1+b2+b3+b4+b5+b6 + w*0.5362;
        b6 = w*0.115926;
      }
      // RMS-normalised to 0.5 so the `ng` levels carry over. Deliberately not
      // peak-limited: clamping a heavy-tailed pink distorts, and noiseG leaves headroom.
      let sum = 0; for (let i = 0; i < n; i++) sum += d[i]*d[i];
      const g = 0.5 / Math.sqrt(sum/n);
      for (let i = 0; i < n; i++) d[i] *= g;
      _speechNoise = buf;
      return buf;
    }
    // Flutter: F0 and loudness wander at random, never as a sine (a sine is vibrato
    // and reads as a machine). Two octaves of cosine-interpolated value noise, ~9 Hz
    // and ~3 Hz, peak about 1. ⚠ Duplicated in oracle-worklet.js (flutterAt).
    function flutterAt(t, salt) {
      const knot = (i) => {
        let h = Math.imul((i | 0) ^ salt, 0x2c1b3c6d); h ^= h >>> 15; h = Math.imul(h, 0x297a2d39); h ^= h >>> 15;
        return (h >>> 0) / 2147483648 - 1;
      };
      const oct = (x) => { const i = Math.floor(x), u = (1 - Math.cos(Math.PI * (x - i))) / 2; return knot(i) * (1 - u) + knot(i + 1) * u; };
      return 0.65 * oct(t * 9) + 0.45 * oct(t * 3.1 + 517);
    }
    // 20 s of it at 8 kHz, looped; a line starts it at a random offset.
    let _flutter = null;
    function flutterBuffer(ctx) {
      if (_flutter) return _flutter;
      const rate = 8000, n = rate * 20;
      const buf = ctx.createBuffer(1, n, rate), d = buf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = flutterAt(i / rate, 0x5eed);
      return (_flutter = buf);
    }

    // Speech channels: tv (TV, PA, welcome), scene (voices inside a broadcast,
    // routed as tv), npc (people in the room, routed as tv), ui (Read Aloud, dry bus). A line cancels only its own
    // channel (or queues); cancel() with none stops all. Read Aloud ducks tv.
    // see docs/systems-accessibility.md#speech-channels-what-a-typed-command-stops
    const CHANNELS = { tv: { lines: [] }, scene: { lines: [] }, npc: { lines: [] }, ui: { lines: [] } };
    const QUEUE_MAX = 3;          // lines that may wait behind the one speaking
    const GIVEN_S = 20;           // how long a word said on a channel stays given

    // ── Performance: a voice that varies from line to line (`opt.vary`) ─────
    // A booth that says every line from the voice's resting pitch, with the same accent
    // on every stress, is a tape. With `vary` a speaker keeps a running state on its
    // channel: register, range and pace each wander about the voice's own, a mean-
    // reverting walk one step per line; a new topic starts high and the lines after it
    // step down (a paratone); and the line's own dice pick how each accent is shaped.
    // see docs/systems-procedural-audio.md#performance-vary
    const PERF = {
      keySd:    1.1,    // semitones: the register's spread, line to line
      rangeSd:  0.14,   // log: how far the accents move
      rateSd:   0.035,  // log: the pace
      pull:     0.72,   // how much of the last line's offset a line keeps (0 none, 1 a free walk)
      paraUp:   1.6,    // semitones a new topic starts above the speaker's level ...
      paraStep: 0.55,   // ... and each line after it steps down ...
      paraFloor: -0.6,  // ... to here
      gapS:     4,      // this long since the speaker's last line ended is a new topic
      jump:     0.3,    // so is a rise in excite this big over their last line
    };
    // A passage against single sentences, from one speaker reading both (voice-fit, Part 4
    // against Part 3): 11% faster, and the accents' range narrowed by a third. A line of one sentence
    // is untouched; the full effect is reached at four.
    // see docs/proposals/oracle-next.md item 3
    const PASSAGE = { rate: 0.11, range: 0.35 };
    // The fall in loudness across a sentence, dB from its start to its end, and the extra
    // drop on everything after its nucleus. A voice may carry its own (loudFall, postNuc).
    // see docs/proposals/oracle-next.md item 7
    // `unacc`: the share of the fall an unaccented sound takes.
    const LOUD = { fall: 3, post: 2, unacc: 0.5 };
    const _perf = new Map();   // `${channel}|${speaker}` → state
    const NO_PERF = { on: false, amt: 0, key: 1, range: 1, rate: 1, r: () => 0.5, s: null, topic: false, n: 0 };
    // A new topic: the caller says so (`opt.topic`), the speaker was quiet `gapS`, their
    // excite jumped, or another speaker had the channel (the colour man's turn ends and
    // the play-by-play starts fresh). Seeded off the speaker, the text and their line
    // count, so a repeated line is said differently and a run from a fresh state repeats.
    function performLine(chName, who, text, opt, nowS, e, amt) {
      const id = chName + '|' + who;
      let s = _perf.get(id);
      if (!s) {
        s = { key: 0, range: 0, rate: 0, n: 0, lines: 0, end: -1e9, e: 0 };
        _perf.set(id, s);
        if (_perf.size > 64) _perf.delete(_perf.keys().next().value);
      }
      const chan = CHANNELS[chName];
      const dice = (h) => () => { h = (h + 0x6D2B79F5) | 0; let x = Math.imul(h ^ (h >>> 15), 1 | h); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
      const h0 = (hashName(who + '|' + text + '|' + s.lines) >>> 0) || 1;
      const r = dice(h0);
      const gauss = () => Math.max(-2.5, Math.min(2.5, Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r())));
      const a = PERF.pull, k = Math.sqrt(1 - a * a);
      s.key   = s.key   * a + PERF.keySd   * k * gauss();
      s.range = s.range * a + PERF.rangeSd * k * gauss();
      s.rate  = s.rate  * a + PERF.rateSd  * k * gauss();
      const turn = chan.lastWho != null && chan.lastWho !== who;
      const topic = !!opt.topic || !s.lines || nowS - s.end > PERF.gapS || e - s.e >= PERF.jump || turn;
      s.n = topic ? 0 : s.n + 1;
      const para = Math.max(PERF.paraFloor, PERF.paraUp - PERF.paraStep * s.n);
      s.lines++; s.e = e; chan.lastWho = who;
      const out = { on: true, amt, r, s, topic, n: s.n,
        key: 2 ** ((s.key + para) * amt / 12), range: Math.exp(s.range * amt), rate: Math.exp(s.rate * amt) };
      // A layer of this line (speak's `layers`) rolls the same dice from where the line's own start: six
      // draws are spent above, so a fork skips them, and the line and its layers shape every accent alike.
      out.fork = () => { const f = dice(h0); for (let i = 0; i < 6; i++) f(); return { ...out, r: f }; };
      return out;
    }
    const READER_DUCK_DB = -12;
    const NPC_DUCK_DB = -10;     // the TV under a person in the room
    const stopAll = (nodes) => nodes.forEach(n => { try { n.stop(); } catch { /* already stopped */ } });
    function cancel(channel){
      const names = channel ? [channel === 'reader' ? 'ui' : channel] : Object.keys(CHANNELS);
      for (const name of names) {
        const ch = CHANNELS[name];
        if (!ch) continue;
        for (const line of ch.lines) { stopAll(line.src); line.duck?.release(); }
        ch.lines = [];
      }
    }
    // For the natural (non-ORACLE) reader: logreader.js holds it per utterance.
    const readerDuck = (opts) => duck(['tv'], READER_DUCK_DB, opts || {});
    // Seconds until a channel falls silent, queued lines included.
    function left(channel = 'tv') {
      const ch = CHANNELS[channel];
      if (!ctx || !ch) return 0;
      return ch.lines.reduce((m, l) => Math.max(m, l.end - ctx.currentTime), 0);
    }

    // Worklet back end, the default: speak() schedules into recorders, samples them into
    // tracks every WK.frame s, and hands those to oracle-worklet.js (LF pulse into a Klatt
    // cascade). The output stage is shared. The graph speaks until the module loads, where
    // it can't, after a failure, and for `backend: 'graph'`.
    // The pitch controller (docs/proposals/oracle-neural.md). A voice may carry `pitchNet`:
    // a small network fitted to its speaker (tools/voice-fit/ddsp/syllable.py, exported by
    // export-net.py) that gives each vowel a pitch correction in cents from the line's
    // phones, their durations as the rules set them, and stress. Between vowel centres the
    // correction is joined linearly, so nothing moves inside a vowel, and it touches the f0
    // track only, after the rules have built it. Worklet back end only.
    const _pnCache = new WeakMap();
    function pitchNetOf(doc) {
      let n = _pnCache.get(doc);
      if (n) return n;
      const deq = (t) => {
        const bin = atob(t.b64), a = new Float32Array(bin.length);
        for (let i = 0; i < bin.length; i++) { const v = bin.charCodeAt(i); a[i] = (v > 127 ? v - 256 : v) * t.scale; }
        return { a, shape: t.shape };
      };
      n = { W: Object.fromEntries(Object.entries(doc.weights).map(([k, t]) => [k, deq(t)])),
        ix: new Map(doc.phones.map((p, i) => [p, i])), vow: new Set(doc.vowels) };
      _pnCache.set(doc, n);
      return n;
    }
    // One direction of one GRU layer, as PyTorch's (gates in r, z, n order).
    function gruRun(W, suf, xs, H, rev) {
      const wi = W['gru.weight_ih_' + suf].a, wh = W['gru.weight_hh_' + suf].a, bi = W['gru.bias_ih_' + suf].a, bh = W['gru.bias_hh_' + suf].a;
      const I = xs[0].length, T = xs.length, out = new Array(T), gi = new Float32Array(3 * H), gh = new Float32Array(3 * H);
      const sig = (v) => 1 / (1 + Math.exp(-v));
      let h = new Float32Array(H);
      for (let s = 0; s < T; s++) {
        const t = rev ? T - 1 - s : s, x = xs[t];
        for (let r = 0; r < 3 * H; r++) {
          let a = bi[r], b = bh[r];
          for (let j = 0, o = r * I; j < I; j++) a += wi[o + j] * x[j];
          for (let j = 0, o = r * H; j < H; j++) b += wh[o + j] * h[j];
          gi[r] = a; gh[r] = b;
        }
        const nh = new Float32Array(H);
        for (let j = 0; j < H; j++) {
          const rg = sig(gi[j] + gh[j]), z = sig(gi[H + j] + gh[H + j]);
          nh[j] = (1 - z) * Math.tanh(gi[2 * H + j] + rg * gh[2 * H + j]) + z * h[j];
        }
        out[t] = h = nh;
      }
      return out;
    }
    // The GRU's last layer per phone, for a phone head (pitch or formant): `at` holds each
    // phone's start and, last, the line's end (s).
    function headRun(doc, codes, at, acc) {
      const N = pitchNetOf(doc), W = N.W, H = doc.hidden, n = codes.length;
      const emb = W['emb.weight'], E = emb.shape[1];
      let xs = codes.map((c, i) => {
        const x = new Float32Array(E + 4), k = N.ix.get(c) ?? 0;
        for (let j = 0; j < E; j++) x[j] = emb.a[k * E + j];
        x[E] = Math.log(Math.max(at[i + 1] - at[i], 1e-3)) / 3;
        x[E + 1] = acc[i];
        x[E + 2] = n > 1 ? i / (n - 1) : 0;
        x[E + 3] = N.vow.has(c) ? 1 : 0;
        return x;
      });
      for (let l = 0; l < doc.layers; l++) {
        const f = gruRun(W, 'l' + l, xs, H, false), b = gruRun(W, 'l' + l + '_reverse', xs, H, true);
        xs = f.map((v, i) => { const o = new Float32Array(2 * H); o.set(v); o.set(b[i], H); return o; });
      }
      return xs;
    }
    // The output layer's row o for each phone, through tanh.
    function headOut(doc, xs, o) {
      const W = pitchNetOf(doc).W, ow = W['out.weight'].a, ob = W['out.bias'].a, K = 2 * doc.hidden;
      return xs.map(x => { let a = ob[o]; for (let j = 0; j < K; j++) a += ow[o * K + j] * x[j]; return Math.tanh(a); });
    }
    // Cents per phone.
    function pitchCents(doc, codes, at, acc) {
      return headOut(doc, headRun(doc, codes, at, acc), 1).map(v => v * doc.cents);
    }
    // The f0 track (column 0) times the vowels' corrections, joined between vowel centres.
    function applyPitchNet(doc, plist, tracks, frames, frame, NP) {
      const at = plist.map(q => q.at).concat(frames * frame);
      const cents = pitchCents(doc, plist.map(q => q.p), at, plist.map(q => q.acc));
      const vow = pitchNetOf(doc).vow, cs = [], vs = [];
      plist.forEach((q, i) => { if (vow.has(q.p)) { cs.push((at[i] + at[i + 1]) / 2); vs.push(cents[i]); } });
      if (!cs.length) return;
      for (let f = 0, j = 1; f < frames; f++) {
        const t = f * frame;
        let c;
        if (t <= cs[0]) c = vs[0];
        else if (t >= cs[cs.length - 1]) c = vs[vs.length - 1];
        else { while (cs[j] < t) j++; c = vs[j - 1] + (vs[j] - vs[j - 1]) * (t - cs[j - 1]) / (cs[j] - cs[j - 1]); }
        tracks[f * NP] *= Math.pow(2, c / 1200);
      }
    }
    // PITCH WITH MOMENTUM (the target approximation model, qTA: Prom-on, Xu and Thipakorn 2009;
    // Xu and Prom-on 2014). Each pitch target is reached by setTargetAtTime, a first-order
    // approach that rushes to the target and parks there; against David's Part 3 the voice
    // held its pitch still more often (17% of frames to his 13%), moved less from frame to
    // frame (0.103 semitones to his 0.129) and then jumped further between the flat stretches
    // (a spread of 3.15 semitones to his 2.31): a staircase, which is heard as monotone. A
    // larynx has mass. Here the f0 track, in semitones, goes through three matched one-pole
    // stages, qTA's critically damped third-order system, at `lam` a second: plateaus become
    // slopes and steps S-curves, and the stepped declination falls continuously. The delay
    // (about 3 / lam) is left in: English accents peak later than ORACLE puts them.
    function flowPitch(tracks, frames, frame, NP, lam) {
      const a = 1 - Math.exp(-frame * lam);
      let y1 = 0, y2 = 0, y3 = 0;
      for (let f = 0; f < frames; f++) {
        const hz = tracks[f * NP];
        if (!(hz > 0)) continue;
        const x = 12 * Math.log2(hz);
        if (f === 0 || !(y3 > 0)) { y1 = y2 = y3 = x; }
        y1 += (x - y1) * a; y2 += (y1 - y2) * a; y3 += (y2 - y3) * a;
        tracks[f * NP] = 2 ** (y3 / 12);
      }
    }
    // The formant controller (docs/proposals/oracle-teacher.md): one network for every voice,
    // trained on VCTK's 108 speakers with each one's vocal-tract length taken out, so it moves
    // formants the way people do from sound to sound and leaves where a voice's sit alone.
    // Per phone it gives F1 to F3 at 20, 50 and 80% through each sonorant, as log ratios on
    // the rules'; the correction is joined through those points and back to none at each
    // obstruent's middle, so nothing wobbles inside a sound. It cut Whisper's word error on
    // the 200-line gate set from 68% to 54%. Loaded with the worklet (oracle-formant.json);
    // until then, and with TUNING.formantNet 0, the rules speak alone. Worklet back end only.
    let _fnUrl = _SELF_SRC ? new URL('oracle-formant.json', _SELF_SRC).href : '', _formantNet = null, _fnLoading = false;
    // The source controller beside it (oracle-source.json): per vowel, rd, tilt and ah, as the
    // people in VCTK vary their breathiness and press from syllable to syllable where ORACLE's
    // source holds still. TUNING.sourceNet 0 turns it off.
    let _snUrl = _SELF_SRC ? new URL('oracle-source.json', _SELF_SRC).href : '', _sourceNet = null, _snLoading = false;
    // And the consonant controller (oracle-consonant.json): per fricative, affricate and stop,
    // the noise band's centre (nf), level (af) and width (nq), as context moves them in VCTK:
    // /k/ before /iy/ brighter than before /uw/, an onset /t/ louder than one in a cluster.
    let _cnUrl = _SELF_SRC ? new URL('oracle-consonant.json', _SELF_SRC).href : '', _consonantNet = null, _cnLoading = false;
    function loadFormantNet() {
      if (typeof global.fetch !== 'function') return;
      const get = (url, set, what) => global.fetch(url).then(r => (r.ok ? r.json() : null)).then(d => { if (d) set(d); },
        (e) => console.warn('[voice] ' + what + ' controller unavailable:', e && e.message));
      if (!_formantNet && !_fnLoading && _fnUrl) { _fnLoading = true; get(_fnUrl, d => { _formantNet = d; }, 'formant'); }
      if (TUNING.sourceNet > 0 && !_sourceNet && !_snLoading && _snUrl) { _snLoading = true; get(_snUrl, d => { _sourceNet = d; }, 'source'); }
      if (TUNING.consonantNet > 0 && !_consonantNet && !_cnLoading && _cnUrl) { _cnLoading = true; get(_cnUrl, d => { _consonantNet = d; }, 'consonant'); }
    }
    // rd, tilt and ah times each vowel's correction, joined between vowel centres as pitch is.
    function applySourceNet(doc, plist, tracks, frames, frame, NP) {
      const at = plist.map(q => q.at).concat(frames * frame);
      const codes = plist.map(q => doc.alias[q.p] || q.p);
      const xs = headRun(doc, codes, at, plist.map(q => q.acc));
      const outs = doc.tracks.map((_, o) => headOut(doc, xs, o).map(v => v * doc.lim[o]));
      const vow = pitchNetOf(doc).vow, cs = [], vs = [];
      codes.forEach((c, i) => { if (vow.has(c)) { cs.push((at[i] + at[i + 1]) / 2); vs.push(outs.map(o => o[i])); } });
      if (!cs.length) return;
      const col = doc.tracks.map(k => WK_TRACK.indexOf(k));
      for (let f = 0, j = 1; f < frames; f++) {
        const t = f * frame;
        let v;
        if (t <= cs[0]) v = vs[0];
        else if (t >= cs[cs.length - 1]) v = vs[vs.length - 1];
        else { while (cs[j] < t) j++; const u = (t - cs[j - 1]) / (cs[j] - cs[j - 1]); v = vs[j].map((b, k) => vs[j - 1][k] + (b - vs[j - 1][k]) * u); }
        for (let k = 0; k < col.length; k++) tracks[f * NP + col[k]] *= Math.exp(v[k]);
      }
    }
    // nf, af and nq times each obstruent's correction, held flat over the phone: obstruents don't glide.
    function applyConsonantNet(doc, plist, tracks, frames, frame, NP) {
      const at = plist.map(q => q.at).concat(frames * frame);
      const codes = plist.map(q => doc.alias[q.p] || q.p);
      const ob = new Set(doc.obstruents);
      if (!codes.some(c => ob.has(c))) return;
      const xs = headRun(doc, codes, at, plist.map(q => q.acc));
      const outs = doc.tracks.map((_, o) => headOut(doc, xs, o));
      const col = doc.tracks.map(k => WK_TRACK.indexOf(k));
      codes.forEach((c, i) => {
        if (!ob.has(c)) return;
        const m = col.map((_, k) => Math.exp(outs[k][i] * doc.lim[k]));
        for (let f = Math.floor(at[i] / frame), e = Math.min(frames, Math.floor(at[i + 1] / frame)); f < e; f++)
          for (let k = 0; k < col.length; k++) tracks[f * NP + col[k]] *= m[k];
      });
    }
    function formantLogs(doc, codes, at, acc) {
      const xs = headRun(doc, codes, at, acc);
      const cols = [0, 1, 2, 3, 4, 5, 6, 7, 8].map(o => headOut(doc, xs, o));
      return codes.map((_, i) => cols.map(c => c[i] * doc.flim));   // 9 per phone: point-major, F1..F3
    }
    // Vowels the formant controller never learned as themselves: it reads RP's long 'ah' (AAR) as GA's
    // AA, through its alias, and pulled 'arms' back to the American vowel (David, 2026-12-03). The rules'
    // own targets stand for these; the controller still shapes everything round them.
    const NET_OWN_VOWEL = new Set(['AAR', 'LOTR', 'AER', 'UWR', 'AEN', 'LOTN', 'AAN', 'AON', 'UWN', 'OWN', 'EYN', 'ERN', 'EHN', 'AYN', 'AWN']);
    function applyFormantNet(doc, plist, tracks, frames, frame, NP) {
      const at = plist.map(q => q.at).concat(frames * frame);
      const codes = plist.map(q => doc.alias[q.p] || q.p);
      const out = formantLogs(doc, codes, at, plist.map(q => q.acc));
      const son = new Set(doc.sonorants), ts = [], vs = [];
      // VCTK's speakers are mostly British and drop the r: the controller learned to lift
      // /ɝ/'s F3 (by about 270 Hz on the fitted voice) and so took the r-colour off. On r
      // sounds it keeps F1 and F2 and leaves F3 to the rules.
      const RH = TUNING.rhoticF3 > 0 ? new Set(['ER', 'R']) : null;
      codes.forEach((c, i) => {
        if (son.has(c)) doc.points.forEach((u, j) => { ts.push(at[i] + u * (at[i + 1] - at[i])); const o = out[i].slice(3 * j, 3 * j + 3); if (RH && RH.has(c)) o[2] = 0; if (NET_OWN_VOWEL.has(plist[i].p)) o[0] = o[1] = o[2] = 0; if (plist[i].own && TUNING.rhoticF3 > 0) o[0] = o[1] = o[2] = 0; vs.push(o); });
        else if (c[0] !== '_') { ts.push((at[i] + at[i + 1]) / 2); vs.push([0, 0, 0]); }
      });
      if (!ts.length) return;
      const col = [WK_TRACK.indexOf('f1'), WK_TRACK.indexOf('f2'), WK_TRACK.indexOf('f3')];
      for (let f = 0, j = 1; f < frames; f++) {
        const t = f * frame;
        let v;
        if (t <= ts[0]) v = vs[0];
        else if (t >= ts[ts.length - 1]) v = vs[vs.length - 1];
        else { while (ts[j] < t) j++; const u = (t - ts[j - 1]) / (ts[j] - ts[j - 1]); v = [0, 1, 2].map(k => vs[j - 1][k] + (vs[j][k] - vs[j - 1][k]) * u); }
        for (let k = 0; k < 3; k++) tracks[f * NP + col[k]] *= Math.exp(v[k]);
      }
    }
    const WK_TRACK = ['f0', 'jitA', 'jitB', 'av', 'ah', 'af', 'f1', 'f2', 'f3', 'f4', 'q1', 'q2', 'q3', 'q4',
      'nf', 'nq', 'nzf', 'nzdb', 'tilt', 'closure', 'rd', 'creak', 'fb', 'ff'];   // ⚠ the same list, in the same order, as TRACK in oracle-worklet.js
    const WK = {
      frame: 0.005,     // track resolution, s
      cascK: 0.10,      // cascade level vs frication; both back ends within ~1 dB
      srcK: 1, aspK: 1, fricK: 1, closureK: 1,
      fricPulse: 0.6,   // a voiced fricative's noise drops this far in the closed phase (scaled by `natural`)
      bwK: 1,           // every formant bandwidth, scaled
      bwF: [0.75, 1, 1.2, 1],   // F1-F4 bandwidths each (F1 and F2 come from b1/b2 below when they're set); F3 fitted per frame to David
      // F1 and F2 bandwidths rising with their formant, as a speaker's do (fitted to David per
      // frame: tools/voice-fit/fit-bandwidths.mjs), scaled in the worklet by a voice's fshift
      b1A: 65, b1B: 0.1, b2A: 85, b2B: 0.1,
      // pulse dispersion (worklet `disp`, `dispA`): eight allpass sections at 0.8 spread each
      // pulse through its period; vowel crest factor 11.7 to 10.9 dB against David's 10.4.
      // David chose the strong setting by ear over moderate (six at 0.7) and none
      disp: 8, dispA: 0.8,
      // The higher-pole correction (worklet `Shelf`): VCTK's men sit 10-15 dB over the
      // cascade from 3 kHz up and 5 dB under 250 Hz (docs/proposals/oracle-teacher.md, timbre)
      hpcHz: 2800, hpcDb: 16, lowHz: 200, lowDb: 0,   // a low shelf blurs /iy/'s F1, and VCTK's close mics lift the bass anyway
      hbHz: 4500, hbK: 0.003, hbH: 0.035,  // breath above 4.5 kHz on voicing, and on /h/ and aspiration (worklet `hb1`/`hb2`)
      tiltK: 1,         // the graph's tilt corner, scaled, becomes the LF return phase
      emph: 0.88,       // pre-emphasis into the cascade, unity at 500 Hz (else 6-11 dB dark at F3)
      cycJitter: 0.5,   // per-cycle random jitter, as a share of the LFO jitter depth
      shimmer: 0.02,    // per-cycle amplitude spread
      // Mixed excitation (worklet `ahp`): the share of the pulse's power above aperHz swapped for
      // flow-pulsed noise, more on lax periods and less on pressed ones. Fitted on Part 3: the
      // plain pulse held 5 to 9 dB more periodicity than David from 1 to 4 kHz, the buzz, and
      // 0.22 at 600 Hz lands within 1 dB of him in each band below 4 kHz, with the long-term
      // spectrum within 0.6 dB (tools/voice-fit/measure-bands.mjs). 0 is the plain pulse.
      aper: 0.22,
      aperHz: 600,
      // scaled by the voice's `natural`:
      rdBreath: 6,      // Rd rises by this share per unit of aspiration (breath holds the folds apart)
      aspPulse: 0.8,    // how far aspiration drops in the closed phase (0 steady, 1 silent)
      f1Open: 0.7,      // F1 bandwidth widening at the glottis's widest
      f1Rise: 0.04,     // F1 rise at the glottis's widest, as a share of F1
      trach: 1,         // tracheal pole-zero pairs parting with an open, lax glottis (0 off)
      creakJit: 0.2,    // creak: random spread of period length
      creakDip: 0.6,    // creak: every other period this much weaker (diplophonia)
      creakAlt: 0.08,   // creak: and alternately this much longer and shorter
      creakPress: 0.4,  // creak presses the folds: Rd falls by this share
    };
    // Fant (1995) LF timing from Rd. ⚠ Duplicated in oracle-worklet.js (lfFromRd).
    function lfFromRd(rd) {
      const ra = (-1 + 4.8 * rd) / 100, rk = (22.4 + 11.8 * rd) / 100;
      const rg = rk / (4 * (0.11 * rd / (0.5 + 1.2 * rk) - ra));
      const tp = 1 / (2 * rg);
      return { te: tp * (1 + rk), tp, ra };
    }
    // Bisection: te rises with Rd across 0.3-2.7.
    function rdFromTe(oq) {
      let lo = 0.3, hi = 2.7;
      for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (lfFromRd(m).te < oq) lo = m; else hi = m; }
      return (lo + hi) / 2;
    }
    let _wkUrl = _SELF_SRC ? new URL('oracle-worklet.js', _SELF_SRC).href : '';
    const _wkState = new WeakMap();   // context -> true | false | Promise
    function loadOracleWorklet(c) {
      c = c || ensureContext();
      if (!c || !c.audioWorklet || !_wkUrl) return Promise.resolve(false);
      if (_wkState.has(c)) return Promise.resolve(_wkState.get(c));
      loadFormantNet();
      const p = c.audioWorklet.addModule(_wkUrl).then(() => { _wkState.set(c, true); return true; },
        (e) => { _wkState.set(c, false); console.warn('[voice] worklet back end unavailable:', e && e.message); return false; });
      _wkState.set(c, p);
      return p;
    }
    // SIBYL, the neural voice (client/shared/sibyl/, docs/proposals/sibyl.md): given a line's tracks and
    // trace, its worker makes the sound in pieces and speak() plays them where the worklet's would go.
    // On for players unless they turn it off (`audio.sibyl` in settings.js). The engine's own default is off, so the dev
    // panel's Voice Lab, which never loads those settings, tunes ORACLE. Loaded by the first line that wants it.
    // Until it's ready, or for good on a device too slow for it, ORACLE sounds the line itself.
    const SIBYL_MIN_RATE = 3;                                  // seconds of speech a second must make, beside a game
    const SIBYL_TIMING = ['speed', 'pause', 'durs', 'final', 'finalCoda', 'finalU', 'stressLen', 'lilt', 'decl', 'vs', 'mic', 'sell', 'level', 'verb', 'pitchMax', 'natural', 'jitter', 'breath'];
    // Who announces. The women are VCTK's American ones who aren't breathy (2026-12-24). The men are Lombard Grid's (g) and
    // LibriTTS's (l): VCTK's American men have gravel in their own recordings, 18 to 25% of it against 4 to 11, and an
    // announcer has to be clear and resonant (2026-12-25). SIBYL_ON_AIR keeps those men for the mic, so nobody else is cast as one.
    const SIBYL_ON_AIR = /^[gl]\d/;
    const SIBYL_CLEAR = new Set(['g53', 'g14', 'g46', 'g48', 'l4898', 'l4788', 'l8629', 'p297', 'p299', 'p300', 'p301', 'p307', 'p310', 'p312', 'p317', 'p318', 'p333', 'p339']);
    // How long it sits out after four late lines, a slow timing or a failed load, before it's timed again (2026-12-28: it
    // was the session, and four stutters in an evening put the whole TV back on ORACLE). Then the last one, over and over.
    const SIBYL_REST_MS = [30000, 60000, 120000, 300000];
    const SIBYL_LOADS = 4;                                     // and how many times it's fetched before that's that
    let _sib = null, _sibMake = () => new Worker(new URL('sibyl/worker.js', _SELF_SRC), { type: 'module' });
    // Its delivery, how long each sound is and where the pitch goes, learned from people (sibyl/tune.js). It runs here and
    // not in the worker, since speak() has to give a line's length back. Without it a line keeps ORACLE's delivery.
    let _sibTuneMake = async () => {
      if (!_SELF_SRC) return null;                             // not in a page: a gate gives its own (setSibylTune)
      const [{ Tune }, r] = await Promise.all([import(new URL('sibyl/tune.js', _SELF_SRC)), fetch(new URL('sibyl/tune.bin', _SELF_SRC))]);
      if (!r.ok) throw new Error(`tune.bin: ${r.status}`);
      return Tune.load(await r.arrayBuffer());
    };
    // Nobody in the recordings calls a goal, so a big call gets a wider tune than the network's and keeps the held key
    // vowel ORACLE gives it (TUNING.learnedHold). TUNING.learnedMax can hand such lines back to ORACLE, and with them
    // every line of a voice sold harder than that (`sell`), so a presenter doesn't come and go.
    function loadSibyl() {
      if (_sib) return;
      const sb = _sib = { state: 'loading', lines: new Map(), n: 0, lead: 0.2, late: 0, rests: 0, loads: 0, tune: null, tuned: null, think: 0 };
      // `think` is how long a line's delivery takes this device (s). It comes out of a line's head start, so it's added to it.
      sb.tuned = Promise.resolve().then(_sibTuneMake).then((t) => { if (t) sb.think = Math.min(0.1, t.warm()); sb.tune = t; }, (e) => console.warn('[sibyl] no delivery:', e && e.message));
      // ORACLE has the lines while it rests. The worker stays, so a line under way is finished and coming back is a
      // timing, not a download; one that failed is started again.
      sb.rest = (m) => {
        if (sb.state === 'off') return;
        sb.state = 'off'; console.warn('[sibyl] off:', m);
        if (!sb.w && sb.loads >= SIBYL_LOADS) return;
        setTimeout(() => { if (_sib !== sb) return; if (sb.w) sb.w.postMessage({ type: 'time' }); else start(); }, SIBYL_REST_MS[Math.min(sb.rests++, SIBYL_REST_MS.length - 1)]);
      };
      const fail = (m) => { try { sb.w?.terminate(); } catch { /* never started */ } sb.w = null; sb.lines.clear(); if (sb.state === 'off') sb.state = 'loading'; sb.rest(m); };
      const start = () => {
        sb.loads++;
        try { sb.w = _sibMake(); } catch (e) { return fail(e && e.message); }
        sb.w.onerror = (e) => fail(e && e.message);
        sb.w.onmessage = hear;
      };
      const hear = ({ data: m }) => {
        if (m.type === 'piece') sb.lines.get(m.id)?.(m);
        else if (m.type === 'failed') fail(m.message);
        else if (m.type === 'ready') {
          if (m.rate < SIBYL_MIN_RATE) { if (sb.state === 'off') sb.state = 'loading'; return sb.rest(`this device makes ${m.rate.toFixed(1)} s of speech a second`); }
          // the first piece's time over again, since the game is busy too
          Object.assign(sb, { state: 'on', late: 0, plan: m.plan, speakers: m.speakers, rate: m.rate, effort: !!m.effort, lead: Math.max(0.12, Math.min(0.6, 0.06 + m.lead * 2)) });
        }
      };
      start();
    }
    // Who a name is, among SIBYL's speakers: one or two of their sex, mixed, off the name alone, so
    // somebody sounds the same every day and on every machine. Their own pitch, near enough.
    const _sibCast = new Map();
    // `who` is what a named voice asks for: a speaker by their name in the recordings, or a mix, [[id, share], ...], and
    // `at` how far off their own pitch, 1 being theirs; without it, it's whatever brings them to the voice's f0.
    // `clear` draws from SIBYL_CLEAR alone (an announcer); an accent with nobody on that list draws from everyone.
    function sibylVoice(name, sex, f0, accent, who, clear, at) {
      const rp = isBritish(accent) && _sib.speakers.some(s => s.accent === 'rp' && s.sex === sex) ? 'rp' : undefined;
      const key = name + '|' + sex + '|' + (rp || '') + (clear ? '|clear' : '');
      let v = _sibCast.get(key);
      if (!v) {
        const d = mulberry32(hashName(name + '|sibyl')); let pool = _sib.speakers.map((s, i) => [s, i]).filter(([s]) => s.sex === sex && (s.accent || undefined) === rp && (clear || !SIBYL_ON_AIR.test(s.id))).map(x => x[1]);
        const own1 = who ? (Array.isArray(who) ? who : [[who, 1]]).map(([id, w]) => [_sib.speakers.findIndex(s => s.id === id), w]) : null;
        let mix = own1 && own1.every(([i]) => i >= 0) ? own1 : null;
        if (!mix) {
          if (clear) { const c = pool.filter(i => SIBYL_CLEAR.has(_sib.speakers[i].id)); if (c.length) pool = c; }
          const a = pool.splice(Math.floor(d() * pool.length), 1)[0], b = pool[Math.floor(d() * pool.length)], k = d() < 0.4 || b == null ? 1 : 0.55 + 0.35 * d();
          mix = k === 1 ? [[a, 1]] : [[a, k], [b, 1 - k]];
        }
        const own = Math.exp(mix.reduce((x, [i, w]) => x + w * Math.log(_sib.speakers[i].f0), 0));
        v = { mix, pitch: mix === own1 && at || Math.max(0.88, Math.min(1.14, f0 / own)), sex, accent: rp };
        _sibCast.set(key, v);
      }
      return v;
    }
    // The line's SIBYL voice, or null for ORACLE's own: a robot's, a voice being mixed or doubled, and a caller that
    // asks for ORACLE (`sibyl: false`: the Architect's head, whose voice is several ORACLE renders laid together).
    function sibylFor(c, opt, V) {
      if (!_settings.sibyl || opt.sibyl === false || opt._layer || opt.layers || opt.blend || opt.mods || (V.mods && !V.sibyl) || (opt.backend || 'worklet') !== 'worklet') return null;
      if (V.steps || V.buzz > 0 || V.rmod > 0 || V.crush > 0) return null;
      loadSibyl();
      if (_sib.state !== 'on' || _wkState.get(c) !== true) return null;
      const sex = opt.sex === 'male' || opt.sex === 'female' ? opt.sex : V.f0 >= 145 ? 'female' : 'male';
      return sibylVoice(String(opt.seed || 'voice'), sex, V.f0, opt.accent || V.accent, V.sibyl, !!(opt.announcer || opt.pa), V.sibylPitch);
    }
    // Fetches the voice before anybody speaks, for a login: it's 7 MB, and the first line would be ORACLE's while it came.
    // Not for a player who'd never hear it.
    function warmSibyl() { if (_settings.enabled && _settings.sibyl && (_settings.tv || _settings.npcVoices !== false)) loadSibyl(); }
    // Something about to speak on air asks this first: a promise while SIBYL is still loading (it starts it), so the
    // first lines aren't said in ORACLE's voice and the rest in SIBYL's; null when there's nothing to wait for. It
    // resolves when the voice is on or has given up, or after `ms`. `who` is who's asking, and each waits only once:
    // the login's greeting giving up on a slow line doesn't cost the TV its own wait.
    const SIBYL_WAIT_MS = 8000;
    let _sibWait = new Map(), _sibWaited = new Set();
    function whenVoiceReady(who = 'tv', ms = SIBYL_WAIT_MS) {
      if (_sibWaited.has(who) || !_settings.enabled || !_settings.tv || !_settings.sibyl) return null;
      const c = ensureContext(); if (!c) return null;
      loadOracleWorklet(c); loadSibyl();
      const loading = () => { const wk = _wkState.get(c); return !!wk && (_sib.state === 'loading' || (_sib.state === 'on' && wk !== true)); };   // (wk: a promise while it loads; false or missing, SIBYL can't play here)
      if (!loading()) return null;
      if (!_sibWait.has(who)) _sibWait.set(who, new Promise((ok) => {
        const until = Date.now() + ms;
        const look = () => { if (loading() && Date.now() < until) return void setTimeout(look, 60); _sibWaited.add(who); _sibWait.delete(who); ok(); };
        look();
      }));
      return _sibWait.get(who);
    }

    // How hard SIBYL is told a line is said, for its `excite`: 0 is the speaker's middle, 2 about as hard as anybody
    // in the recordings (tools/voice-fit/neural/effort.py). delivery.js's effort, a yell or a mood's, adds to it.
    const SIBYL_EFFORT = 2;
    // A sold line out of a SIBYL with no effort input (a voice.bin from before 2026-12-24). That network was trained on people
    // reading calmly, so an excited line came out high, quick and calm. What raising your voice does to the sound
    // itself is put on after it: the source's top end comes up and its bottom drops back (a flatter tilt),
    // F1's region opens, a little of it is pushed into a soft clip (strain), and it's louder. `e` is the line's
    // `excite`, 0 to 1; at 0 this is the line as it was. Returns the last node.
    //
    // `told` is a network with the effort input. It brings its own top end up as far as people do (333 of them raised:
    // 5.6 dB at 3 to 5 kHz; a call on air: 6.3), so it gets no tone from here. It had a shelf of 5 dB over 3 kHz until
    // 2026-12-29, which made calls 5 dB too bright and David heard as tinny, with a digital crunch. It gets SIBYL_LOUD: every
    // recording it learned from was levelled, so a goal came out half a dB over small talk, where ORACLE's is 5 to 8.
    const SIBYL_LOUD = 6;                                      // dB at a full call, into the voice's own compressor
    function sibylEffort(c, from, e, told) {
      if (!(e > 0.05)) return from;
      const eq = (type, f, q, db) => { const b = c.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.gain.value = db * e; return b; };
      if (told) { const up = c.createGain(); up.gain.value = 10 ** (SIBYL_LOUD * e / 20); from.connect(up); return up; }
      const low = eq('lowshelf', 240, 0.7, -3), open = eq('peaking', 950, 0.8, 2.5), top = eq('highshelf', 2000, 0.7, 5.5);
      const out = c.createGain(), push = c.createGain(), clip = c.createWaveShaper(), wet = c.createGain();
      out.gain.value = 10 ** (2.5 * e / 20); push.gain.value = 2; clip.curve = driveCurve(0.1); wet.gain.value = 0.16 * e;
      from.connect(low); low.connect(open); open.connect(top); top.connect(out);
      top.connect(push); push.connect(clip); clip.connect(wet); wet.connect(out);
      return out;
    }

    // An AudioParam that remembers what it was told.
    class RecParam {
      constructor(v) { this.v0 = v; this.ev = []; }
      get value() { return this.v0; }
      set value(v) { this.v0 = v; }
      setValueAtTime(v, t) { this.ev.push({ k: 0, v, t }); return this; }
      setTargetAtTime(v, t, tc) { this.ev.push({ k: tc > 0 ? 1 : 0, v, t, tc }); return this; }
      // Web Audio's semantics: time order (ties by creation), targets from the current value.
      sample(t0, frames, step, out, col, stride) {
        const ev = this.ev.slice().sort((a, b) => a.t - b.t);
        let v = this.v0, act = null, j = 0;
        const valAt = (t) => act ? act.v + (act.from - act.v) * Math.exp(-(t - act.t) / act.tc) : v;
        for (let n = 0; n < frames; n++) {
          const ft = t0 + n * step;
          while (j < ev.length && ev[j].t <= ft) {
            const e = ev[j++];
            v = valAt(e.t);
            if (e.k === 0) { v = e.v; act = null; } else act = { v: e.v, tc: e.tc, t: e.t, from: v };
          }
          out[n * stride + col] = valAt(ft);
        }
      }
    }
    const recNode = () => ({
      frequency: new RecParam(0), Q: new RecParam(1), gain: new RecParam(1), detune: new RecParam(0),
      connect: (x) => x, disconnect() {}, start() {}, stop() {}, setPeriodicWave() {},
    });
    const REC = { createOscillator: recNode, createGain: recNode, createBiquadFilter: recNode, createBufferSource: recNode };

    // Posts a line to SIBYL's worker and plays its pieces from t0. Returns the line's stop.
    function playSibyl(c, who, line, t0, end, dest, mods, whisper = 0) {
      const sb = _sib, id = ++sb.n, playing = new Set();
      let gone = false, missed = false;
      const done = () => { gone = true; sb.lines.delete(id); };
      // Late lines are counted against the ones on time: the page stopping for a moment makes one late now and then,
      // and a device too slow for it is late line after line.
      const late = () => { if (missed) return; missed = true; if (++sb.late >= 4) sb.rest('too many late lines'); };
      sb.lines.set(id, (p) => {
        if (gone) return;
        const b = c.createBuffer(1, p.audio.length, 24000), n = c.createBufferSource();
        b.getChannelData(0).set(p.audio);
        n.buffer = b; n.connect(dest);
        const at = t0 + p.at / 24000, miss = c.currentTime + 0.005 - at;
        // A piece that comes late starts where the line has got to, so the mouth and captions stay with
        // it. Lines ask for more time after one, and a device that keeps missing goes back to ORACLE for a while.
        if (miss > 0) { sb.lead = Math.min(0.8, sb.lead + Math.min(0.2, miss)); if (miss > 0.15) late(); }
        if (p.last) { if (!missed) sb.late = Math.max(0, sb.late - 1); done(); }
        if (miss >= b.duration) return;
        n.onended = () => playing.delete(n);
        playing.add(n);
        if (miss > 0) n.start(0, miss); else n.start(at);
      });
      sb.w.postMessage({ type: 'line', id, line, mix: who.mix, pitch: who.pitch, register: sb.plan[who.sex].register, mods, whisper, due: Math.max(0, t0 - c.currentTime) * 1000 }, [line.tracks.buffer]);
      setTimeout(() => { if (!gone) late(); done(); }, Math.max(0, end + 2 - c.currentTime) * 1000);   // (over, and it never all came)
      return () => { if (!gone) { sb.w?.postMessage({ type: 'cancel', id }); done(); } for (const n of playing) { try { n.stop(); } catch { /* over */ } } };
    }

    // An en dash between names reads "versus" only for a voice with `vs` (a booth);
    // in a book it's a span.
    const readMatchups = (text) => String(text).replace(/(\p{L})\s*–\s*(?=\p{Lu})/gu, '$1 versus ');

    // speak(text, { seed, voice, lex, accent, pa, announcer, channel, excite, budget, gain }).
    // `announcer`: somebody announcing with no voice of their own (a narrator, the PA), so never a breathy one.
    // `excite` -1..1 (see deliveryFor). `gain` 0-1 sits a voice under others on its
    // bus; Read Aloud ignores it. `position` (with `ref`, `rolloff`, `maxDistance`)
    // puts the line where the speaker is for the listener, through the seat panner;
    // the result then has `move(pos)` and `state()`. Never doppler, never on 'ui'.
    // see docs/systems-procedural-audio.md#oracle-in-3d
    function speak(text, opt = {}){
      const text0 = text;   // as given, for `layers` (each layer reworks the text itself)
      // 'ui' is the log reader: it bypasses the TV toggle and slider, but the
      // master Sound switch still silences it.
      const ui = opt.channel === 'ui';
      // People in the world have their own switch (`npcVoices`) and speak on the sfx bus,
      // so a player can silence them and keep the TV, or the other way round.
      const npc = opt.channel === 'npc';
      if (!_settings.enabled || (npc ? _settings.npcVoices === false : (!ui && !_settings.tv))) return;
      const c = ensureContext(); if (!c) return;
      if (c.state === 'suspended') c.resume();
      const chName = ui ? 'ui' : opt.channel === 'scene' || opt.channel === 'npc' ? opt.channel : 'tv';
      if (_tvMute && (chName === 'tv' || chName === 'scene')) return;
      // `_layer` (internal: see `layers` below): this render rides another line, so it takes that
      // line's start and performance, and leaves the channel alone.
      const LAYER = opt._layer || null;
      const chan = CHANNELS[chName];
      chan.lines = chan.lines.filter(l => l.end > c.currentTime);
      const queued = !LAYER && !!opt.queue && chan.lines.length > 0;
      if (queued && chan.lines.length > QUEUE_MAX) return null;
      if (!queued && !LAYER) cancel(chName);
      // `opt.voice` overrides the rolled parameters (the Voice Lab auditions with it).
      let V = blendVoice(Object.assign(voiceFromName(opt.seed || text, opt.sex), opt.voice || null), opt.blend);
      // On the TV every voice gets the full natural treatment: none of the rolled synthetic
      // character (grit, tremolo, sub-harmonic, buzz, ring mod, crush, stepped pitch), all of the
      // human variation (David, 2026-12-10). The Voice Lab (`opt.voice`) still hears what it sets.
      const tvNatural = chName === 'tv' && !opt.voice;
      if (tvNatural) Object.assign(V, { natural: 1, steps: 0, drive: 0, growl: 0, growl2: 0, ring: 0, buzz: 0, rmod: 0, crush: 0 });
      // Every voice's timing unless it has its own (ROLL_DURS), and its last word's coda and
      // unstressed vowel, also from VCTK's readers (ORACLE's were 0.63 and 0.75 of theirs; about
      // 60% of each gap, as the aligner runs a final phone through its release; finalU 2 is its
      // cap). Pronunciation, not character, so named voices take it too; a fitted voice (its own
      // durs and finalU, as David's and the natural ones have) keeps its own.
      if (V.durs == null) {
        V.durs = ROLL_DURS;
        if (V.finalCoda == null) V.finalCoda = 1.3;
        if (V.finalU == null) V.finalU = 2;
      }
      if (V.vs) text = readMatchups(text);
      // SIBYL plans in the voice its network was trained on and keeps this one's timing and tune, so a
      // line is as long either way. A British line goes to its English speakers, in RP, if the file has any.
      const SB = sibylFor(c, opt, V), SBmods = SB && Array.isArray(V.mods) ? V.mods : null;   // its worker does these
      // A named voice can carry its accent; the caller's wins.
      let accent = opt.accent || V.accent;
      if (SB) {
        const own = V; V = Object.assign({}, own, _sib.plan[SB.sex].voice, { drive: 0, growl: 0, growl2: 0, ring: 0, f1: 1, bright: 1, mods: null });
        for (const k of SIBYL_TIMING) if (own[k] === undefined) delete V[k]; else V[k] = own[k];
        if (isBritish(accent)) accent = SB.accent;
      }
      if (accent === 'can' && !ui) text = canText(text);
      // NW's tune and pace, fitted to James's Parts 3 and 5 (tools/voice-fit, fit-melody's measure):
      // bigger accents, less fall over the phrase and a shallow fall at the end.
      if (accent === 'nw') { V.lilt *= NW_TUNE.lilt; V.decl *= NW_TUNE.decl; V.nucFallK = (V.nucFallK ?? 1) * NW_TUNE.nucFall; V.speed *= NW_TUNE.speed; V.pause = (V.pause || 1) * NW_TUNE.pause;
        const d = Object.assign({}, V.durs); for (const [p, k] of Object.entries(NW_LONG)) d[p] = (d[p] || 1) * k; V.durs = d; }
      if (accent === 'rp') { V.lilt *= RP_TUNE.lilt; V.nucFallK = (V.nucFallK ?? 1) * RP_TUNE.nucFall; }
      // Never sold on the accessibility channel.
      // `sell` lifts the line's floor; a grave cue (negative excite) still wins.
      const ex0 = (+opt.excite || 0) * TUNING.excitement;
      const exSold = ex0 < 0 ? ex0 : Math.max(ex0, Math.max(0, Math.min(1, +V.sell || 0)) * TUNING.excitement);
      const D = deliveryFor(ui ? 0 : Math.max(-1, Math.min(1, exSold)));
      const micAmt = ui ? 0 : Math.max(0, Math.min(1, +V.mic || 0));
      // Per-voice effort at rest: `f1` opens the jaw, `bright` lifts the source tilt.
      D.f1 *= Math.max(0.9, Math.min(1.15, +V.f1 || 1));
      D.bright *= Math.max(0.8, Math.min(1.4, +V.bright || 1));
      // `opt.delivery`: a bundle of numbers from client/shared/delivery.js (effort: a
      // whisper to a yell), factors on D's keys and amounts added to oq and breath. No
      // bundle, or Read Aloud, changes nothing. see docs/proposals/delivery.md
      const DV = ui || !opt.delivery ? null : opt.delivery;
      if (DV) {
        for (const k in DV.mul || {}) if (typeof D[k] === 'number' && Number.isFinite(+DV.mul[k])) D[k] *= Math.max(0, +DV.mul[k]);
        for (const k in DV.add || {}) if (typeof D[k] === 'number' && Number.isFinite(+DV.add[k])) D[k] += +DV.add[k];
        // `pitchMax`: how far a mood or effort may lift this voice's register (1 keeps it where it was fitted)
        if (V.pitchMax != null) D.pitch = Math.min(D.pitch, Math.max(1, +V.pitchMax));
      }
      // How ORACLE makes its own synth sound excited (or sad): a pressed source, a brighter one, louder vowels, an open jaw.
      // SIBYL was only ever shown the plan of a calm line, whatever the recording did, so to it these are a voice nobody
      // has, and it dropped the first word of a call, by 16 dB at worst (2026-12-29). It's told by the pitch, the timing and its
      // effort input. How creaky the end is stays the delivery's: a call has none.
      D.creakEnd = D.creak;
      if (SB) Object.assign(D, { bright: 1, oq: 0, loud: 1, f1: 1, breath: 0, creak: 1, jitter: 1 });
      // (SIBYL is planned as if voiced and takes the voice out itself, voice.js `hush`: nobody whispered in its
      // recordings, so tracks with no voicing in them are nothing it knows)
      const hushed = DV ? Math.max(0, Math.min(1, +DV.whisper || 0)) : 0, whisperAmt = SB ? 0 : hushed;
      // A voice's own pause length, apart from its speed: pauses are divided by `speed`
      // like every sound, but a fast talker doesn't pause less (tools/voice-fit fits this).
      if (V.pause) D.pause = (D.pause || 1) * Math.max(0.5, Math.min(4, +V.pause));
      if (V.durs) D.durs = V.durs;
      if (V.final != null) D.final = Math.max(0, Math.min(2, +V.final));
      // an unstressed last vowel's own scale (Turk and Shattuck-Hufnagel 2007): see segmentDuration
      D.finalU = Math.max(0, Math.min(2, +(V.finalU ?? TUNING.finalU)));
      // the stressed vowel's own polysyllabic shortening (segmentDuration); 0 is none
      D.polyStress = Math.max(0, Math.min(1, +(V.polyStress ?? TUNING.polyStress)));
      // a content word's vowels against a function word's (segmentDuration); 0 is off
      D.wordClass = Math.max(0, Math.min(2, +(V.wordClass ?? TUNING.wordClass)));
      // how far each sound strays from its rule length (durVaryShape); 1 is David's, 0 none
      D.durVary = Math.max(0, Math.min(2, +(V.durVary ?? TUNING.durVary)));
      // the final rhyme's consonants, apart from its vowel (segmentDuration); 1 is none
      D.finalCoda = Math.max(1, Math.min(2, +(V.finalCoda ?? 1)));
      D.closeK = Math.max(0.5, Math.min(3, +(V.closeK ?? TUNING.closeK)));
      // a voice's own stress-length contrast, on top of the mood's (the fitted voice's 0.45 took David's
      // in-word ratio from 1.68 to 1.45, his 1.33)
      D.stressLen = (D.stressLen ?? 1) * Math.max(0, +(V.stressLen ?? 1));
      if (D.finalK !== 1) D.final = Math.max(0, Math.min(3, (D.final ?? 1) * D.finalK));   // phrase-final lengthening, 1 is Klatt's   // per-phone lengths, for segmentDuration and estimateDuration alike
      // Per line: a speaker's register drifts a little from line to line (±0.35
      // semitone), so consecutive lines don't sit on one pitch. Drawn from the text, so
      // a line always comes out the same (renders compare track for track). Not on
      // Read Aloud; `natural` 0 is none.
      let lh = 0x9e3779b9; for (const ch of String(text)) lh = Math.imul(lh ^ ch.charCodeAt(0), 0x85ebca6b) >>> 0;
      const lineReg = ui || V.steps ? 1 : 2 ** (((lh >>> 8) / 16777216 - 0.5) * 0.7 * Math.max(0, Math.min(1, V.natural ?? 1)) / 12);
      // A performing voice (opt.vary): this line's step of the speaker's state. Never on
      // Read Aloud or a stepped (robot) voice.
      const varyAmt = ui || V.steps ? 0 : Math.max(0, Math.min(1, opt.vary === true ? 1 : +opt.vary || 0)) * TUNING.vary * Math.max(0, Math.min(1, V.natural ?? 1));
      const P = LAYER ? LAYER.P : varyAmt > 0 ? performLine(chName, String(opt.seed || 'voice'), String(text), opt, c.currentTime, D.e - D.g, varyAmt) : NO_PERF;
      if (P.on) {
        D.rate *= P.rate;
        // the run at the nucleus: harder when sold
        D.rush = (0.05 + 0.1 * D.e) * varyAmt * (0.6 + 0.8 * P.r());
      }
      const F0 = V.f0 * D.pitch * lineReg * P.key, ringAmt = V.ring, fshift = V.fshift * (DV ? Math.max(0.9, Math.min(1.1, +DV.fshift || 1)) : 1);
      // ⚠ No character (drive, growl, buzz, rmod, crush) on the accessibility
      // channel: texture costs intelligibility. `natural` is allowed.
      const driveAmt = ui ? 0 : (V.drive || 0);
      const growlAmt = ui ? 0 : (V.growl || 0);
      // mix(k) moves a factor toward 1 as nat falls.
      const nat = Math.max(0, Math.min(1, V.natural ?? 1));
      const mix = nat === 1 ? (k => k) : (k => 1 + (k - 1) * nat);
      D.nat = nat;
      const clamp01 = x => Math.max(0, Math.min(1, +x || 0));
      const buzzAmt = ui ? 0 : clamp01(V.buzz), rmodAmt = ui ? 0 : clamp01(V.rmod), crushAmt = ui ? 0 : clamp01(V.crush);
      const pq = V.steps ? (f => F0 * 2 ** (Math.round(12 * Math.log2(f / F0)) / 12)) : (f => f);
      // Set → convert → clear, all synchronously (see lexLook).
      _lex = accent === 'can' ? Object.assign({}, CAN_LEX, opt.lex) : (opt.lex || null); _yod = isBritish(accent);
      // Words said on this channel in the last GIVEN_S seconds count as given.
      const nowS = c.currentTime;
      chan.said = (chan.said || []).filter(x => nowS - x.at < GIVEN_S);
      _given = opt.fresh ? null : chan.said.map(x => x.w);
      let phon;
      try {
        _sold = D.e >= 0.35;
        phon = applyAccent(textToPhonemes(text), accent);
        if (_said) for (const w of _said) chan.said.push({ w, at: nowS });
        phon = applyAssimilation(phon);
        if (!isBritish(accent)) phon = applyFlap(phon);
      }
      finally { _lex = null; _yod = false; _given = null; _said = null; _sold = false; }
      if (!phon.length) return;
      if (D.e >= 0.35) phon = soldNucleus(phon);
      // Every line reads at the narrator's own pace; opt.budget is deliberately
      // unused. ⚠ Broadcast's nodeHoldMs is fitted to TUNING.rate: re-measure both
      // if durations are retuned.
      // A passage reads faster and narrower than a single sentence: a reader settles into
      // it. Grows over the line's first four sentences (see PASSAGE).
      const passK = Math.min(1, Math.max(0, phon.filter(isTerm).length - 1) / 3);
      const speed = V.speed * TUNING.rate * D.rate * (1 + PASSAGE.rate * passK);
      // 'ui' is a dry bus (see busFor).
      const out = busFor(ui ? 'ui' : npc ? 'sfx' : 'tv_voice');
      // `S` builds the source side: real nodes, or recorders for the worklet.
      const wantWk = (opt.backend || 'worklet') === 'worklet';
      const wk = wantWk && _wkState.get(c) === true && typeof global.AudioWorkletNode === 'function';
      if (wantWk && !wk) loadOracleWorklet(c);
      const S = wk ? REC : c;
      const closure = wk ? new RecParam(0) : null;
      // Worklet only: `tense` is Rd per syllable (0.3 pressed, 1 modal, 2.7 breathy);
      // `creakP` asks for statement-final creak.
      const rd0 = rdFromTe(Math.max(0.4, Math.min(0.85, V.oq + D.oq * nat)));
      const tense = wk ? new RecParam(rd0) : null;
      const creakP = wk ? new RecParam(0) : null;

      const master = c.createGain(); master.gain.value = 0.9 * (ui ? 1 : Math.max(0, Math.min(1, opt.gain ?? 1))) * (DV ? Math.max(0.1, Math.min(2.5, +DV.gain || 1)) : 1);
      const ringGain = c.createGain(); ringGain.gain.value = 1 - ringAmt;
      const lfo = c.createOscillator(); lfo.frequency.value = 50;
      const lfoDepth = c.createGain(); lfoDepth.gain.value = ringAmt;
      lfo.connect(lfoDepth).connect(ringGain.gain);

      // Presence: a wide PEAK at 3 kHz for consonants (a shelf also lifts sibilant hiss).
      const presence = c.createBiquadFilter();
      presence.type = 'peaking'; presence.frequency.value = 3000;
      presence.Q.value = 0.9; presence.gain.value = TUNING.presenceDb + 2 * D.e;
      // Keeps a loud vowel from swamping the next consonant.
      const comp = c.createDynamicsCompressor();
      comp.threshold.value = -22; comp.knee.value = 12; comp.ratio.value = TUNING.compRatio;
      comp.attack.value = 0.004; comp.release.value = 0.12;
      // ⚠ `master` must reach `out` through this chain: a missing edge is a silent
      // voice that throws nothing, and the voice smoke never builds nodes.
      // `rmod`: ring mod after the tract (`ring` is a 50 Hz tremolo); its carrier
      // joins the line's sources.
      let rmodOsc = null;
      if (rmodAmt > 0) {
        const into = c.createGain(), dry = c.createGain(), wet = c.createGain();
        dry.gain.value = 1 - rmodAmt; wet.gain.value = 0;
        rmodOsc = c.createOscillator(); rmodOsc.frequency.value = Math.max(1, +V.rmodHz || 30);
        // a product of sines has half the power: lift by root two
        const depth = c.createGain(); depth.gain.value = rmodAmt * Math.SQRT2;
        rmodOsc.connect(depth).connect(wet.gain);
        ringGain.connect(into);
        into.connect(dry).connect(presence);
        into.connect(wet).connect(presence);
        master.connect(ringGain);
      } else {
        master.connect(ringGain).connect(presence);
      }
      presence.connect(comp);
      // Drive after the compressor (as a transmitter), with buildLayer's curve.
      let voiceTail = comp;
      // `mic`: the broadcast chain. Proximity bass, an air shelf, a second presence
      // peak and a fast, hard compressor so every syllable sits at the front. Make-up
      // gain keeps level and colour separate.
      if (micAmt > 0) {
        const prox = c.createBiquadFilter(); prox.type = 'lowshelf'; prox.frequency.value = 180; prox.gain.value = 6 * micAmt;
        const mud = c.createBiquadFilter(); mud.type = 'peaking'; mud.frequency.value = 450; mud.Q.value = 1.1; mud.gain.value = -3 * micAmt;
        const pres2 = c.createBiquadFilter(); pres2.type = 'peaking'; pres2.frequency.value = 4500; pres2.Q.value = 1.2; pres2.gain.value = 4 * micAmt;
        const air = c.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 9000; air.gain.value = 2 * micAmt;
        const bc = c.createDynamicsCompressor();
        bc.threshold.value = -16 - 10 * micAmt; bc.knee.value = 4; bc.ratio.value = 2 + 6 * micAmt;
        bc.attack.value = 0.002; bc.release.value = 0.08;
        const makeup = c.createGain(); makeup.gain.value = 1 + 0.6 * micAmt;
        comp.connect(prox).connect(mud).connect(pres2).connect(air).connect(bc).connect(makeup);
        voiceTail = makeup;
      }
      if (driveAmt > 0) {
        const vs = c.createWaveShaper();
        vs.curve = driveCurve(driveAmt);
        vs.oversample = '4x';
        // clipping sounds louder: trim so grit and level stay separate
        const trim = c.createGain(); trim.gain.value = 1 - driveAmt * 0.35;
        voiceTail.connect(vs).connect(trim);
        voiceTail = trim;
      }
      // `crush`: the retro stage on the finished voice (1 is 4 bits at 4.2 kHz). Its
      // worklet must outlive a queued line's wait. Trimmed like drive.
      if (crushAmt > 0) {
        const crushOut = c.createGain(); crushOut.gain.value = 1 - 0.5 * crushAmt ** 4;
        const from = Math.max(c.currentTime, queued ? chan.lines[chan.lines.length - 1].end : 0);
        const until = from + 1 + 1.5 * estimateDuration(phon, speed, undefined, D);
        const into = retroStage(c, { rate: 24000 * 2 ** (-2.5 * crushAmt), bits: Math.round(16 - 12 * crushAmt), ref: 0.6 }, {}, crushOut, until);
        voiceTail.connect(into);
        voiceTail = crushOut;
      }
      // `level`: a named voice's own loudness, applied AFTER the compressors (before them they squash it straight back)
      // TV leveller: every voice into one slow, deep compressor and out at one loudness, so a
      // bright or mic'd voice no longer stands over a soft one. `level` still sits after it.
      if (tvNatural) {
        const pre = c.createGain(); pre.gain.value = 2;
        const lv = c.createDynamicsCompressor();
        lv.threshold.value = -30; lv.knee.value = 8; lv.ratio.value = 10; lv.attack.value = 0.01; lv.release.value = 0.3;
        const mk = c.createGain(); mk.gain.value = 3.5;
        voiceTail.connect(pre).connect(lv).connect(mk); voiceTail = mk;
      }
      if (!ui && +V.level > 0 && +V.level !== 1) { const lv = c.createGain(); lv.gain.value = Math.max(0.25, Math.min(3, +V.level)); voiceTail.connect(lv); voiceTail = lv; }
      // `opt.position`: the finished voice goes through the seat panner before its bus, so
      // the horn's slaps come from the same place as the voice. No doppler: the worklet has
      // no detune to take it, and nobody talks fast enough to need one.
      const sp = !ui && opt.position != null ? spatialOpen(out, { ...opt, doppler: false }, null) : null;
      const dest = sp ? sp.input : out;
      // `opt.reverb` (0 to 1): a send off the finished voice into a SPACES room (`opt.space`, 'stone' unset),
      // on top of the dry line. Never on 'ui'.
      if (!ui && +opt.reverb > 0 && reverbNode) {
        const space = SPACES[opt.space] ? opt.space : 'stone';
        const send = c.createGain(); send.gain.value = Math.min(1, +opt.reverb) * 2.5;
        voiceTail.connect(send).connect(sourceRoomInput('sfx', space));
      }
      // `opt.pa`: through a street horn. Never on 'ui'.
      if (opt.pa && !ui) {
        const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 420; hp.Q.value = 0.9;
        const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200; lp.Q.value = 1.4;
        const horn = c.createBiquadFilter(); horn.type = 'peaking'; horn.frequency.value = 1600; horn.Q.value = 1.2; horn.gain.value = 6;
        const clip = c.createWaveShaper(); clip.curve = driveCurve(0.45); clip.oversample = '2x';
        const dry = c.createGain(); dry.gain.value = 0.8;
        voiceTail.connect(hp).connect(lp).connect(horn).connect(clip).connect(dry).connect(dest);
        // two slaps, no feedback
        for (const [t, g] of [[0.13, 0.32], [0.29, 0.16]]) {
          const d = c.createDelay(0.5); d.delayTime.value = t;
          const dg = c.createGain(); dg.gain.value = g;
          clip.connect(d).connect(dg).connect(dest);
        }
      } else {
        voiceTail.connect(dest);
      }
      // 'verb': a voice's own reverb, 0 to 1, on top of the room's: a hall's tail (SPACES.hall) on a send of its own,
      // one convolver per bus shared by every line, so a voice can carry its space wherever it's heard. Never on 'ui'.
      if (!ui && +V.verb > 0) {
        const vs = c.createGain(); vs.gain.value = Math.min(1, +V.verb) * 0.6;
        voiceTail.connect(vs).connect(voiceVerb(c, dest));
      }

      const glot = S.createOscillator(); glot.frequency.value = F0;
      glot.setPeriodicWave(glottalWave(c, Math.max(0.4, Math.min(0.85, V.oq + D.oq * nat)), buzzAmt));
      // A gentle top-end tame; the source rolls off on its own.
      const tilt = S.createBiquadFilter();
      tilt.type = 'lowpass'; tilt.frequency.value = 5200; tilt.Q.value = 0.4;
      // Jitter: random flutter (flutterAt) on the graph; the worklet draws its own
      // from jitA. jit2 is the drawn vowel's 6.3 Hz waver, silent otherwise: left
      // running under every line it was a steady vibrato. Shimmer rides the master gain.
      // `_off` is a start offset, so no two lines wander alike.
      const flutterSrc = (rate) => {
        const b = c.createBufferSource(); b.buffer = flutterBuffer(c); b.loop = true;
        b.playbackRate.value = rate; b._off = Math.random() * 19;
        return b;
      };
      const JIT_K = 1.17;   // the old pair's combined depth, sqrt(1 + 0.6²)
      const jit = wk ? S.createOscillator() : flutterSrc(0.9 + Math.random() * 0.2);
      if (wk) { jit.type = 'triangle'; jit.frequency.value = 9; }
      const jitG = S.createGain(); jitG.gain.value = F0 * V.jitter * JIT_K * D.jitter * nat; jit.connect(jitG).connect(glot.frequency);
      const jit2 = S.createOscillator(); jit2.type = 'sine'; jit2.frequency.value = 6.3;
      const jit2G = S.createGain(); jit2G.gain.value = 0; jit2.connect(jit2G).connect(glot.frequency);
      // Glottal FM on the SOURCE (before the tract, unlike `ring`/`rmod`), scaled by F0.
      //   growlRatio  0.5 sub-harmonic creak (default), 1 brighter, non-integer inharmonic
      //   growl       index · growlWave modulator wave · growl2 a second modulator
      // growl2 is PARALLEL on purpose (diplophonia), unlike buildLayer's series op2.
      // ⚠ Started later with everything in `src`, never by hand here, or cancel()
      // can't stop it and it drones forever.
      let growlOsc = null, growl2Osc = null;
      if (growlAmt > 0) {
        growlOsc = S.createOscillator();
        growlOsc.type = OSC_WAVES.includes(V.growlWave) ? V.growlWave : 'sine';
        growlOsc.frequency.value = F0 * (V.growlRatio ?? 0.5);
        const growlG = S.createGain(); growlG.gain.value = F0 * growlAmt;
        growlOsc.connect(growlG).connect(glot.frequency);
        if (V.growl2 > 0) {
          growl2Osc = S.createOscillator();
          growl2Osc.type = OSC_WAVES.includes(V.growl2Wave) ? V.growl2Wave : 'sine';
          growl2Osc.frequency.value = F0 * (V.growl2Ratio ?? 1.5);
          const g2 = S.createGain(); g2.gain.value = F0 * V.growl2;
          growl2Osc.connect(g2).connect(glot.frequency);
        }
      }
      const shim = wk ? S.createOscillator() : flutterSrc(0.55 + Math.random() * 0.1);
      const shimG = S.createGain(); shimG.gain.value = 0.05 * nat; shim.connect(shimG).connect(master.gain);
      // Voicing gates the SOURCE, ahead of the tract, so the tract rings out and
      // aspiration can run through it (`aspG`).
      const voiced = S.createGain(); voiced.gain.value = 0;
      glot.connect(voiced).connect(tilt);
      const tract = S.createGain(); tract.gain.value = 1;   // the bank's sum
      // Four formants with near-constant bandwidths in Hz: Q = f/BW per phoneme,
      // clamped at 16 (sharper whistles).
      const F_BW = [90, 130, 200, 280];
      const qFor = (f, k) => Math.max(3, Math.min(16, f / F_BW[k]));
      // The shared buildResonatorBank; its handles let the bands glide.
      const bands = [0,1,2,3].map(k => {
        const f = k === 3 ? 3600 : 500;
        return { freq: f, q: qFor(f, k), gain: k === 0 ? 1 : 0.4 };
      });
      const bank = wk ? bands.map(b => {
        const filter = REC.createBiquadFilter(), gain = REC.createGain();
        filter.frequency.value = b.freq; filter.Q.value = b.q; gain.gain.value = b.gain;
        return { filter, gain };
      }) : buildResonatorBank(tilt, tract, bands);
      const forms = bank.map(b => b.filter), fgain = bank.map(b => b.gain);

      // Parallel-bank gains from the cascade's all-pole response at each formant
      // (Klatt's parallel branch). CASCADE_FIT rescales per index to the tuned
      // average, since the source, `tilt` and `presence` already set the brightness.
      const CASCADE_FIT = [1, 1.49, 3.97, 20.17];
      const cascadeA = (F, wide) => {
        const bw = F_BW.map(b => b * (wide ? 1.8 : 1));
        return F.map((fn, n) => {
          let a = fn / bw[n];
          for (let k = 0; k < 4; k++) {
            if (k === n) continue;
            a *= (F[k]*F[k]) / Math.hypot(F[k]*F[k] - fn*fn, bw[k]*fn);
          }
          return a;
        });
      };
      // ⚠ Normalised to a fixed reference (the neutral vowel), not to F1 = 1, so
      // a nasal murmur stays quieter than the vowel after it.
      const A_REF = cascadeA([600*fshift, 1200*fshift, 2400*fshift, 3600*fshift], false)[0];
      // Closed-tract F1 at full strength (voice bar ~-16 dB, clear speech): measured
      // more intelligible.
      const MURMUR_F1 = 1;
      const cascadeGains = (F, wide) => {
        const A = cascadeA(F, wide);
        // clamp AFTER the rescale, or the floor flattens the variation
        return A.map((x, k) => Math.max(0.02, Math.min(2.5, (x / A_REF) * CASCADE_FIT[k])));
      };
      // Nasal antiformant (a negative peaking filter), voiced path only: what tells
      // M, N and NG apart.
      const nzero = S.createBiquadFilter();
      nzero.type = 'peaking'; nzero.frequency.value = 1500; nzero.Q.value = 4; nzero.gain.value = 0;
      tract.connect(nzero).connect(master);

      const nz = S.createBufferSource(); nz.buffer = speechNoise(c); nz.loop = true;
      // Frication noise: two identical bandpasses in series steepen the skirts
      // (still unity at the peak), then a 9 kHz lowpass cuts air with no cue in it.
      // Beside the band, a flat path (`fl` on the phoneme): the same noise high-passed.
      // ⚠ nz connects to nbp FIRST: fm-smoke finds the band as the source's first filter.
      const nbp = S.createBiquadFilter(); nbp.type = 'bandpass'; nbp.frequency.value = 4000; nbp.Q.value = 3;
      const nbp2 = S.createBiquadFilter(); nbp2.type = 'bandpass'; nbp2.frequency.value = 4000; nbp2.Q.value = 3;
      const nhp = S.createBiquadFilter(); nhp.type = 'highpass'; nhp.frequency.value = FRIC_FLAT_HZ;
      nhp.Q.value = 20 * Math.log10(FRIC_FLAT_Q);   // ⚠ a Web Audio highpass takes Q in dB
      const bandG = S.createGain(); bandG.gain.value = 1;
      const flatG = S.createGain(); flatG.gain.value = 0;
      const nlp = S.createBiquadFilter(); nlp.type = 'lowpass'; nlp.frequency.value = 9000; nlp.Q.value = 0.7;
      // ⚠ Always set both bandpasses together. The band follows the speaker's size
      // (`fshift`): a shorter tract has a smaller front cavity and a higher /s/.
      const setNoiseBand = (f, q, when, tc, fl = 0) => {
        f *= fshift;
        if (curRound) f *= ROUND_NOISE;
        for (const n of [nbp, nbp2]) {
          if (tc) n.frequency.setTargetAtTime(f, when, tc); else n.frequency.setValueAtTime(f, when);
          n.Q.setValueAtTime(q, when);
        }
        const [wb, wf] = fricMix(f, q, fl, c.sampleRate);
        bandG.gain.setTargetAtTime(wb, when, tc || 0.004);
        flatG.gain.setTargetAtTime(wf, when, tc || 0.004);
      };
      const noiseG = S.createGain(); noiseG.gain.value = 0;
      nz.connect(nbp).connect(nbp2).connect(bandG).connect(nlp);
      nz.connect(nhp).connect(flatG).connect(nlp);
      nlp.connect(noiseG).connect(master);
      // Aspiration: the same noise through the TRACT (/h/, the puff after /p t k/,
      // breath), so the formants shape it.
      const aspG = S.createGain(); aspG.gain.value = 0;
      nz.connect(aspG).connect(tilt);

      // A queued line starts after the last one on its channel, one line gap on (`gapMs` sets this line's own).
      const after = queued ? chan.lines[chan.lines.length - 1].end + (opt.gapMs != null ? +opt.gapMs : (TUNING.lineGapMs || 0)) / 1000 : 0;
      const t0 = LAYER ? LAYER.t0 : Math.max(c.currentTime + 0.05 + (SB ? _sib.lead + _sib.think : 0), after); let t = t0;
      // F4's starting frequency; setF moves it with F3.
      forms[3].frequency.setValueAtTime(3600 * fshift, t0);
      // Formants glide (22 ms default, per-phoneme `tc`: slow transitions ARE
      // /w y r/). `wide` broadens the bands for nasality.
      // Lip rounding read ahead (roundAhead): a consonant before /u w o/ is said with
      // the lips already rounded, which pulls F2 and F3 down and darkens a sibilant.
      let curRound = false;
      const ROUND_F2 = 0.88, ROUND_F3 = 0.94, ROUND_NOISE = 0.85;
      // The bank starts every formant at 500 Hz. The first target of a line snaps there:
      // glided, a line that opens on a vowel sweeps F2 up from 500 through it, and the
      // IH of "It's" came out as the AY of "eyet's".
      let fFirst = true;
      const setF = (when, arr, wide, tc) => {
        const snap = fFirst; fFirst = false;
        const k0 = snap ? 0.001 : tc || 0.022;
        const r2 = curRound ? ROUND_F2 : 1, r3 = curRound ? ROUND_F3 : 1;
        // F4 follows F3 at half the distance, kept 500 Hz clear: up for /i/, down for /r/.
        const f3 = arr[2] * r3, f4 = Math.max(f3 + 500, 3600 + 0.5 * (f3 - 2500));
        const F = [arr[0]*fshift*D.f1, arr[1]*r2*fshift, f3*fshift, f4*fshift];
        const A = cascadeGains(F, wide);
        // R-COLOUR is a low F3 that rings: David's /ɝ/ had F3 at 1680 Hz and 110 wide, the
        // voice's 255 wide with every vowel's bandwidth. Nothing but an r takes F3 under
        // 2.1 kHz, so that's the cue: narrower as it falls, up to 1.8 times by 1.7 kHz.
        const rq = TUNING.rhoticF3 > 0 ? 1 + 0.8 * TUNING.rhoticF3 * Math.max(0, Math.min(1, (2100 - F[2] / fshift) / 400)) : 1;
        for (let k = 0; k < 4; k++) {
          forms[k].frequency.setTargetAtTime(F[k], when, k0);
          forms[k].Q.setTargetAtTime(qFor(F[k], k) * (k === 2 ? rq : 1) / (wide ? 1.8 : 1), when, k0);
          // amplitudes glide too (stepping clicks)
          fgain[k].gain.setTargetAtTime(A[k], when, k0);
        }
        if (closure) closure.setTargetAtTime(0, when, k0);
      };
      // Closed tract (voice bar under /b d g/, voicing under /v z/): F1 ~220 Hz, the
      // rest nearly silent (else it's a nasal). F2/F3 still travel to the locus.
      const murmur = (when, lf, keep = MURMUR_KEEP) => {
        const L = lf || [350, 1500, 2500];
        if (fFirst) { fFirst = false; for (let k = 1; k < 3; k++) forms[k].frequency.setTargetAtTime(L[k] * fshift, when, 0.001); }
        forms[0].frequency.setTargetAtTime(220 * fshift, when, 0.008);
        forms[0].Q.setTargetAtTime(3, when, 0.008);
        forms[1].frequency.setTargetAtTime(L[1] * (curRound ? ROUND_F2 : 1) * fshift, when, 0.012);
        forms[2].frequency.setTargetAtTime(L[2] * (curRound ? ROUND_F3 : 1) * fshift, when, 0.012);
        fgain[0].gain.setTargetAtTime(MURMUR_F1, when, 0.006);
        for (let k = 1; k < 4; k++) fgain[k].gain.setTargetAtTime(keep, when, 0.006);
        if (closure) closure.setTargetAtTime(1, when, 0.006);
      };
      // A breath in before a big call.
      if (D.e >= 0.6) {
        setF(t0, [600, 1200, 2400], false, 0.01);
        aspG.gain.setTargetAtTime(ASP_BREATH_IN * (0.5 + 0.5 * D.e) * nat, t0, 0.05);
        aspG.gain.setTargetAtTime(0, t0 + 0.17, 0.03);
        t += 0.22;
      }
      // A lip smack: the lips parting off silence, a tick a few ms long, before about a
      // third of the lines that start from quiet. Recorded voices have them; a line
      // that never does is one tell of a synth. Picked off the text, so a line repeats.
      else if (!queued && TUNING.smack > 0 && nat > 0 && (hashName('smack' + text) % 100) < 35 * TUNING.smack) {
        // in the lead-in before t0 (always at least 50 ms out), so the line's length is unchanged
        const ts = t0 - 0.045;
        setNoiseBand(2200, 1.1, ts, 0.001, 0.5);
        noiseG.gain.setTargetAtTime(SMACK * nat, ts, 0.0006);
        noiseG.gain.setTargetAtTime(0, ts + 0.004, 0.002);
      }

      // Prosody: declination and accents, worked out per PHRASE.
      const tail = String(text).trim();
      // `asks`: the line ends on a question, so no creak. `rise`: and it's not a
      // wh-question, so the end goes up.
      const asks  = /\?["'’”)]*\s*$/.test(tail);
      const rise  = asks && phon.findLast(isTerm) !== '_QW';
      const trail = /(\.{2,}|…)["'’”)]*\s*$/.test(tail);
      // A shouted line is held at full effort throughout.
      const shoutLine = lineCaps(text).shout;
      // Declination resets at every terminal pause.
      const phrases = [[]];
      for (const code of phon) {
        phrases[phrases.length-1].push(code);
        if (isTerm(code)) phrases.push([]);
      }
      if (!phrases[phrases.length-1].length) phrases.pop();
      // A phrase's length for its declination stops where its voice does: with the pause that
      // ends it counted in, the last vowel was pitched about 0.8 of the way down (2026-11-24).
      const phraseDur = phrases.map(ph => estimateDuration(isTerm(ph.at(-1)) ? ph.slice(0, -1) : ph, speed, undefined, D) || 1);
      // read off the mark that ends each phrase
      const phraseDecl = phrases.map(ph => {
        const end = ph[ph.length-1];
        return (end === '_Q' ? V.decl * 0.45 : end === '_E' ? V.decl * 1.25 : V.decl) * D.decl * nat;
      });
      // A sold line peaks on its exclamation; "!!" goes higher, even for a calm voice.
      const phraseK = phrases.map(ph => {
        const end = ph[ph.length-1];
        if (end === '_XX') return 2 ** (1.5 * Math.max(D.e, 0.4) * nat / 12);
        return D.e > 0 && end !== '_X' ? 2 ** (-2 * D.e * nat / 12) : 1;
      }).map((k, i) => (i > 0 && phrases[i - 1].at(-1) === '_P') ? k * 2 ** (1.5 * nat / 12) : k)   // a new paragraph starts 1.5 semitones up
        // and each sentence after the first in a paragraph starts a little lower (0.3 st
        // a step, two at most, under the full stop's reset), so a run of sentences settles instead of every
        // one starting fresh at the top like a list.
        .map((k, i) => {
          let n = 0;
          for (let j = i - 1; j >= 0 && phrases[j].at(-1) !== '_P'; j--) n++;
          return k * 2 ** (-0.3 * Math.min(2, n) * nat / 12);
        });
      const phraseBang = phrases.map(ph => (ph[ph.length-1] === '_XX' ? 2 : ph[ph.length-1] === '_X' ? 1 : 0));
      const lilt = V.lilt * D.range * nat * P.range * (1 - PASSAGE.range * passK);
      let phraseIx = 0, phraseT0 = t;
      const totalDur = estimateDuration(phon, speed, undefined, D) || 1;
      // Intrinsic F0: high vowels (low F1) sit slightly higher.
      const intrinsicF0 = f1 => 1 + Math.max(-0.025, Math.min(0.045, (500 - f1) / 500 * 0.05)) * nat;

      // Microprosody from the consonant just released.
      let micro = 1;

      // Boundary tone into each mark: most of how the ear tells which was written.
      // An aside sits two semitones down.
      const ASIDE_K = 2 ** (-2 * nat / 12);
      // A full stop and a wh-question end low; a comma only half-rises, or a list sounds like questions.
      const BOUNDARY = { __: 0.95, _QW: 0.96, _P: 0.95, _C: 1.045, _L: 1.07, _LA: 1.07, _S: 1.03, _D: 1.04, _PO: 0.98, _PC: 1.04, _E: 0.955, _Q: 1.13, _X: 1.02, _XX: 1.03, _M: 1.035 };
      // Accent shapes in units of lilt: the nucleus falls (H* L), half-falls before
      // a non-terminal break, is low (L*) in a question. Prenuclear peaks downstep.
      // '!' sits above all; '^' keeps its own climb.
      const ACC = { nuc: 1.6, pre: 1.15, down: 0.6, fall: 1.0, half: 0.3, low: 0.6, postFall: 0.9, postStress: 0.75 };
      // A performing line rolls its own shapes: how high the nucleus goes, how far each
      // peak steps down, how deep the fall and how late a rise peaks. Plain, it's ACC.
      const pv = (lo, hi) => 1 + P.amt * (lo + (hi - lo) * P.r());
      const AC = P.on
        ? { ...ACC, nuc: ACC.nuc * pv(-0.2, 0.25), down: Math.min(0.9, ACC.down * pv(-0.2, 0.3)), fall: ACC.fall * pv(-0.25, 0.2) }
        : ACC;
      const peakAt = P.on ? 0.3 * pv(-0.4, 0.45) : 0.3;
      // ... and each accent before the nucleus: a plain peak (H*), none at all (the
      // stress stays, the pitch doesn't move), a fresh peak that undoes the downstep, or
      // a scoop that starts low and peaks late (L+H*). Sold lines accent more, not less.
      const accKind = () => {
        if (!P.on) return 'H';
        const x = P.r(), e = Math.max(0, D.e), a = P.amt;
        const pf = 0.22 * (1 - e) * a, pu = (0.1 + 0.12 * e) * a, ps = 0.15 * a;
        return x < pf ? 'flat' : x < pf + pu ? 'up' : x < pf + pu + ps ? 'scoop' : 'H';
      };
      let afterNuc = null, downN = 0, declOff = 0;
      const microEv = [];   // [time from t0, semitones]: onset bumps laid on after flowPitch
      // sagShape's value for the vowel being pitched, and the last prenuclear peak's lift
      let curSag = 1, lastPeak = 1, curPost = false;
      // Graph only (the worklet's `tense` does this): 0 at a phrase's start, 1 at its end,
      // weighted to the back. Voice quality relaxes with it: darker, breathier, softer.
      const relaxAt = frac => (wk || shoutLine) ? 0 : TUNING.relax * nat * Math.max(0, Math.min(1, frac - declOff)) ** 2;
      const pitchAt = (when, frac, stressed, f1, nextCode, nuc, dur, lead = 0) => {
        const df = Math.max(0, frac - declOff), dk = TUNING.declFront * D.declFront, dstep = 1 - (1 - AC.down) * TUNING.downstep * D.downstep * (V.downstepK ?? 1);
        const fall = 1 - (phraseDecl[phraseIx] ?? V.decl) * (df + dk * (1 - (1 - Math.min(1, df)) ** 2 - df));   // declination
        let lift, fallTo = 0, scoop = false;
        if (stressed === 2) lift = 1 + lilt * 3.4 * TUNING.emphasis;
        // a yes/no question's low accent before its rise: David's three started over his median
        // and rose further, so it's half as deep (TUNING.qLow)
        // A yes/no question's nucleus RISES (L*H, or H* into H-H%): David's stressed syllable of
        // the last word was up already ("PEPper?" +4.3 semitones) or climbed through it ("SUNdays?"
        // +1.0 to +2.1). As a low accent (L*) the voice fell through it and left the rise to the
        // last consonant and the silence after, where it wasn't heard (TUNING.qRise; 0 is L*).
        else if (nuc === 'low') lift = TUNING.qRise > 0 ? 1 + lilt * TUNING.qRise : 1 - lilt * AC.low * TUNING.qLow;
        // A list item is a plateau (H-L%): a small accent held level to its comma. David's
        // 'apples, pears, plums' sat at +0.5, +0.1 and -0.1 semitones on his median; as
        // continuations each rose 4 to 6 and the list sounded like questions.
        else if (nuc === 'list' || afterNuc === 'list') lift = 1 + lilt * AC.pre * TUNING.listFlat * TUNING.listPeak;
        else if (nuc && !dur) lift = 1 + lilt;   // held or drawn: starts from a plain accent
        else if (nuc) lift = 1 + lilt * AC.nuc * (downN ? dstep : 1);
        else if (afterNuc === 'fall') lift = 1 - lilt * (stressed ? AC.postStress : AC.postFall) * TUNING.nucFall * D.nucFall * (V.nucFallK ?? 1);
        else if (afterNuc === 'cont') lift = 1 - lilt * AC.half;
        // ... and what follows a question's nucleus stays up and climbs on to the end
        else if (afterNuc === 'low' && TUNING.qRise > 0) lift = 1 + lilt * TUNING.qRise * 1.3;
        else if (stressed && !afterNuc) {
          const k = curContrast && TUNING.contrast > 0 ? 'scoop' : accKind();
          if (k === 'flat') lift = 1 - lilt * 0.15;
          else {
            if (k === 'up') downN = 0;
            lift = 1 + lilt * AC.pre * dstep ** downN * (k === 'up' ? 1.2 : 1);
            downN++; scoop = k === 'scoop'; lastPeak = lift;
          }
        }
        // between two near accents the pitch bridges at the last peak's height, and sags
        // to the old drop only across a longer gap
        // ... and the syllable after a stress in its own word carries the peak on (David's stressed
        // vowel was 0.23 semitones over the rest of its word, the voice's 1.57)
        else if (curPost) lift = 1 + (lastPeak - 1) * TUNING.wordPeak;
        else lift = 1 + (lastPeak - 1) * 0.85 * (1 - curSag) - lilt * 0.45 * curSag;
        // the head before a phrase's first accent starts up, not in a trough (VCTK's readers open ~2 st over the line)
        if (lift !== undefined && !downN && !afterNuc && !nuc && !stressed) lift += lilt * TUNING.preHead * D.preHead;
        if (nuc === 'fall') fallTo = 1 - lilt * AC.fall * TUNING.nucFall * D.nucFall * (V.nucFallK ?? 1);
        // A comma's nucleus holds where its accent took it: David's rose to +2.8 semitones and
        // stayed at +2.4 to the vowel's end, where the half-fall took the voice's to -0.3 (L-H%
        // or H-H%, the continuation; tools/voice-fit/measure-boundary.mjs). Its boundary tone
        // (`hold`) keeps it up. TUNING.contHold 0 is the old half-fall.
        else if (nuc === 'cont') fallTo = TUNING.contHold > 0 ? 1 : 1 - lilt * AC.half;   // (a hold: set to the peak below)
        else if (nuc === 'list') fallTo = 1;   // held level, as the comma's hold below
        if (nuc) afterNuc = nuc;
        // A voice's `peakK` scales only the rises above the line, never the falls: David's
        // accents rose to +4.6 semitones over his median where the voice's reached +3.3, and
        // `lilt`, which scales both, deepened the falls with them (tools/voice-fit/fit-melody.mjs).
        if (lift !== undefined && lift > 1 && V.peakK) lift = 1 + (lift - 1) * V.peakK;
        if (((nuc === 'cont' && TUNING.contHold > 0) || nuc === 'list') && lift !== undefined) fallTo = lift;
        const hold = mix(TUNING.listFlat > 0 && (nextCode === '_L' || nextCode === '_LA') ? 1 : BOUNDARY[nextCode] || 1);   // a list item's plateau has no boundary rise
        const pk = (phraseK[phraseIx] ?? 1) * (curAside ? ASIDE_K : 1);
        const f = pq(F0 * pk * fall * lift * hold * intrinsicF0(f1) * mix(micro));
        // MICROPROSODY at the onset (Lehiste & Peterson 1961, Hombert 1978): after a
        // voiceless obstruent the vowel starts ~5% high and falls to its target in about
        // 50 ms; after a voiced one it starts ~3% low. On top of the small whole-vowel `micro`.
        const onset = micro > 1 ? 1 + (micro - 1) * 3 : micro < 1 ? 1 + (micro - 1) * 2 : 1;
        // On the worklet the onset's bump is laid on the pitch track after its smoothing
        // (flowPitch), which blurred a 15 ms bump to nothing: David's vowels start 0.75
        // semitones over their middle after a voiceless consonant and 0.38 after a voiced
        // obstruent, and fall to it within 50 ms (tools/voice-fit/measure-micro.mjs).
        const microLate = wk && TUNING.microPost > 0 && !V.steps;
        if (microLate && micro !== 1 && dur) microEv.push([when - t0, (micro > 1 ? TUNING.microVl : TUNING.microVd) * TUNING.microPost * nat]);
        // A rising accent peaks late in its vowel, not at the onset: start part way
        // up and reach the peak a third of the way through. A fall starts high.
        // A scoop starts below the line and peaks past the vowel's middle.
        // A question's nucleus rises from wherever the pitch is, at once: as a scoop (a drop
        // below the line, then a peak past the middle) a short vowel spent itself on the drop,
        // "open?" went 99 Hz down to 82 and back to only 87, and it was heard as a fall.
        // After a question's nucleus the syllables leave the pitch to the one rise that runs
        // from it to the end (the terminal contour, which starts at `qNucT`); their own targets
        // broke it into steps and left most of it on the last consonant.
        const qTail = !nuc && afterNuc === 'low' && TUNING.qRise > 0;
        if (qTail) {
          // nothing: the rise carries it
        } else if (nuc === 'low' && TUNING.qRise > 0 && dur && !V.steps) {
          glot.frequency.setTargetAtTime(f, when, 0.03);
          qNucT = when + dur * 0.3; qNucF = f;
        } else if (nuc === 'fall' && curContrast && TUNING.contrast > 0 && dur && !V.steps) {
          // a contrastive nucleus scoops (L+H* L): down over its onset, up to a peak late in
          // the vowel, and only then the fall
          glot.frequency.setTargetAtTime(pq(f / (1 + (lift - 1) * 1.1 * nat)), when - Math.max(lead, 0.03), 0.03);
          glot.frequency.setTargetAtTime(pq(f * (1 + (lift - 1) * 0.4 * TUNING.contrast)), when + dur * 0.15, 0.03 * TUNING.glide * D.glide);
          scoop = true;
        } else if (nuc === 'fall' && TUNING.nucLead > 0 && dur && !V.steps) {
          // A falling nucleus is reached over the consonant before its vowel, not in it: David's
          // statement-final vowel started at -0.7 semitones and fell; the voice's, starting its
          // approach at the vowel from the sag before it, started at -4.0 and rose before it fell
          glot.frequency.setTargetAtTime(f, when - TUNING.nucLead, 0.03);
        } else if (lift > 1 && dur && !fallTo && !V.steps) {
          glot.frequency.setTargetAtTime(pq(f / (1 + (lift - 1) * (scoop ? 1.1 : 0.55) * nat)), when - lead, 0.04 * TUNING.glide * D.glide);
          // a contrast's high is raised over a plain accent's, and reached a little sooner
          const cx = curContrast && TUNING.contrast > 0;
          glot.frequency.setTargetAtTime(cx ? pq(f * (1 + (lift - 1) * 0.4 * TUNING.contrast)) : f, when + dur * (cx ? 0.45 : scoop ? 0.55 : peakAt), 0.05 * TUNING.glide * D.glide);
        } else if (onset !== 1 && dur && !V.steps && !microLate) {
          glot.frequency.setTargetAtTime(pq(f * mix(onset)), when, 0.006);
          glot.frequency.setTargetAtTime(f, when + 0.015, 0.02);
        } else glot.frequency.setTargetAtTime(f, V.steps ? when : when - lead, V.steps ? 0.012 : 0.05 * TUNING.glide * D.glide);
        if (fallTo && dur) glot.frequency.setTargetAtTime(pq(F0 * pk * fall * fallTo * hold * intrinsicF0(f1)), when + dur * (scoop && nuc ? 0.6 : 0.35), Math.max(0.03, dur * 0.3) * TUNING.glide * D.glide);
        micro = 1;
        // Tilt tracks effort. On the worklet `tense` does it, so the tilt stays plain.
        const tf = wk ? TUNING.tiltPlain : stressed === 2 ? TUNING.tiltEmph : stressed ? TUNING.tiltStress : TUNING.tiltPlain;
        tilt.frequency.setTargetAtTime((nat === 1 ? tf : TUNING.tiltPlain + (tf - TUNING.tiltPlain) * nat) * mix(D.bright) * (1 - 0.25 * relaxAt(frac)), when, 0.04);
        return f;
      };

      // Reduction is lexical (cmuLook); this loop only does length and loudness.
      // A fitted voice (tools/voice-fit) carries its own vowels ({ IY: { f, to, vs } }),
      // measured off one speaker, in place of PH's: the shared tables don't change.
      const ownPh = new Map();
      // Otherwise a GA or Canadian voice mixes BASE_VOWELS into PH by its `base`.
      const mixB = isBritish(accent) ? 0 : Math.max(0, Math.min(1, (V.base ?? 0) * TUNING.baseVowels));
      const lerp2 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2]];
      const phOf = (c) => {
        const b = PH[c], o = V.vowels && V.vowels[c];
        // A voice's own consonants: frication band, its level and the stop's aspiration,
        // measured from a speaker (tools/voice-fit/fit-consonants.mjs).
        const cn = V.cons && V.cons[c];
        if (cn && b) {
          if (!ownPh.has(c)) ownPh.set(c, { ...b, ...(cn.nf ? { nf: cn.nf } : {}), ...(cn.ng ? { ng: cn.ng } : {}), ...(cn.asp != null ? { asp: cn.asp } : {}) });
          return ownPh.get(c);
        }
        if (!o && b && mixB > 0 && BASE_VOWELS[c]) {
          if (!ownPh.has(c)) {
            const q = BASE_VOWELS[c], v0 = b.vs || [1, 1, 1], v1 = q.vs || [1, 1];
            const vs = [0, 1].map(k => v0[k] + (v1[k] - v0[k]) * mixB).concat(v0[2]);
            ownPh.set(c, { ...b, f: lerp2(b.f, q.f, mixB), to: b.to && q.to ? lerp2(b.to, q.to, mixB) : b.to,
              vs: b.to ? b.vs : (vs.some(x => Math.abs(x - 1) > 0.005) ? vs : undefined) });
          }
          return ownPh.get(c);
        }
        if (!o || !b) return b;
        if (!ownPh.has(c)) ownPh.set(c, { ...b, f: o.f || b.f, to: o.to || (o.f ? undefined : b.to), vs: o.vs || (o.f ? undefined : b.vs) });
        return ownPh.get(c);
      };
      const phAt = (i) => { while (isMark(phon[i])) i++; return phOf(phon[i]); };
      // How hard a vowel at i starts (0 none, 0.5 light, 1 a glottal catch): only a
      // word-initial vowel; full at a phrase start or under the accent, light after a
      // word that ended on a vowel.
      function hardOnset(i, stressed) {
        let j = i - 1; while (j >= 0 && isMark(phon[j])) j--;
        if (j < 0) return 1;
        if (!PH[phon[j]] || PH[phon[j]].t !== 'P') return 0;
        // every pause in the gap: any but a word gap ('__', a comma, a full stop) is a break
        let k = j;
        for (; k >= 0 && (isMark(phon[k]) || (PH[phon[k]] && PH[phon[k]].t === 'P')); k--) if (!isMark(phon[k]) && phon[k] !== '_' && phon[k] !== '_LA') return 1;
        if (k < 0) return 1;
        // Mid-phrase, a stressed vowel-initial word is glottalised, not stopped: creak with
        // the voice running through (Pierrehumbert and Talkin 1992). With the closure here
        // too, the voice broke voicing at 71% of mid-phrase vowel-initial words to David's 29%.
        if (stressed) return 0.9;
        return k >= 0 && PH[phon[k]] && PH[phon[k]].t === 'V' ? 0.5 : 0;
      }

      let wordSyl = sylFrom(phon, 0), wordScale = sylScale(wordSyl), wordCon = strongFrom(phon, 0);
      const fins = rhymeBreaks(phon), sfins = stressBreaks(phon, fins), gaps = pauseShape(phon), quick = quickShape(phon), feet = footSizes(phon), clips = sonorantClips(phon), shape = phraseShape(phon);
      const inWord = inWordUnstressed(phon);
      const tempo = tempoShape(phon, D.rush), rels = emphReleases(phon), vary = durVaryShape(phon, D.durVary);
      let curAside = false, inhales = 0, lastBreath = t0;   // the line starts on a breath
      const rounds = roundAhead(phon), sags = sagShape(phon);
      let pendingStress = 0, pendingSec = false, pendingHeld = false, pendingLong = 0, prevNasal = false, prevP = null, prevCode = null, prevStart = 0, pendingContrast = false, curContrast = false;
      // How far before a voiceless obstruent the voicing starts to go, after a vowel or sonorant (TUNING.vlLead):
      // the folds part before the tongue closes. Never more than a third of the sound before.
      const vlOff = (at) => TUNING.vlLead > 0 && prevP && (prevP.t === 'V' || prevP.t === 'N' || prevP.t === 'L')
        ? Math.min(TUNING.vlLead, Math.max(0, (at - prevStart) / 3)) : 0;
      // Whether the sound at i is the last before a break (a pause or the line's end), and the next sound
      // after it across a word juncture (soundAfter, a phone's PH row: not the outer nextSound, which gives its code).
      const beforeBreak = (i) => { let j = i + 1; while (j < phon.length && isMark(phon[j])) j++; return j >= phon.length || isBreak(phon[j]); };
      const soundAfter = (i) => { let j = i + 1; while (j < phon.length && (isMark(phon[j]) || phon[j] === '_')) j++; return PH[phon[j]] || null; };
      const vlObs = (q) => !!q && (q.t === 'F' || q.t === 'S') && !q.vd;
      let pendingNuc = null, voicedEnd = null, lastVowelT = t0, lastVowelDur = 0, qNucT = null, qNucF = 0;
      const holdK = shoutLine ? Math.min(D.hold, 1.4) : D.hold;

      // `opt.trace`: an array to receive each phoneme's start (s from line start).
      const trace = Array.isArray(opt.trace) ? opt.trace : SB ? [] : null;
      // A voice can turn the formant controller off for itself (`formantNet: 0`): one whose
      // vowels were measured from people already has what it corrects, and gets it twice.
      const fnet = wk && TUNING.formantNet > 0 && V.formantNet !== 0 ? _formantNet : null;
      const snet = wk && !SB && TUNING.sourceNet > 0 ? _sourceNet : null;
      const cnet = wk && !SB && TUNING.consonantNet > 0 ? _consonantNet : null;
      const plist = wk && (V.pitchNet || fnet || snet || cnet) ? [] : null;   // the phones the controllers read
      for (let i = 0; i < phon.length; i++) {
        const code = phon[i];
        if (code === '^') { pendingHeld = true; continue; }
        if (isLong(code)) { pendingLong = +code.slice(1) || 0; continue; }
        if (code === '+') { let j = i + 1; while (j < phon.length && !isBreak(phon[j])) j++; pendingNuc = nucKind(phon[j]); continue; }
        if (code === '=') continue;
        if (code === '~') { pendingSec = true; continue; }
        if (code === '%') { pendingContrast = true; continue; }
        if (isMark(code)) { pendingStress = code === '!' ? 2 : 1; continue; }
        let p = phOf(code); if (!p) continue;
        if (p.t !== 'P') voicedEnd = null;
        const phStart = t;
        // (a flap from /t/ is a flap to the controllers, which were trained on DX alone)
        // `own`: a vowel and liquid whose formants come from the speaker's own r/l pairs
        // (V.liquids): the controller leaves those alone, since VCTK's mostly British speakers
        // front /u/ and drop the r, and moved "pool" toward "pyool"
        let own = false;
        if (plist && V.liquids) { let j = i + 1; while (isMark(phon[j])) j++; own = !!(V.liquids[code + '|' + phon[j]] || (prevCode && V.liquids[prevCode + '|' + code])); }
        if (plist) plist.push({ p: code === 'DT' ? 'DX' : code, at: t - t0, acc: p.t === 'V' && pendingStress ? 1 : 0, own });
        if (trace) trace.push({ p: code, at: t - t0, ...(p.t === 'V' && pendingNuc ? { nuc: pendingNuc } : null), ...(p.t === 'V' && pendingStress ? { acc: pendingStress } : null), ...(p.t === 'V' && pendingHeld ? { held: 1 } : null), ...(D.e >= 0.35 && quick[i] ? { quick: 1 } : null) });
        const long = pendingLong; pendingLong = 0;
        const nxt = phAt(i+1);
        let nj = i + 1; while (isMark(phon[nj])) nj++;
        const nxtCode = phon[nj];
        // A voice's own vowel before a liquid ("fire", "feel"): the vowel's start and end,
        // and the liquid's own target after it, measured as a pair (V.liquids, keyed
        // 'AY|ER'). Where rule voices sound worst; see tools/voice-fit/fit-liquids.mjs.
        if (V.liquids) {
          const lq = p.t === 'V' && V.liquids[code + '|' + nxtCode];
          const lp = !lq && V.liquids[prevCode + '|' + code];
          if (lq) p = { ...p, f: lq.f, to: lq.to, vs: undefined, df: undefined };
          else if (lp && lp.liq) p = { ...p, f: lp.liq, df: undefined, ownLiq: true };
        }
        // This consonant's locus bent to its vowel (LOCUS_EQ): the one after it, else
        // the one before. The fixed locus for anything else.
        const lf = p.lf && locusEq(p.lf, nxt && nxt.t === 'V' ? nxt.f : prevP && prevP.t === 'V' ? prevP.f : null, TUNING.locusEq, V.locus);
        const segCtx = { rel: rels[i], nxtCode, nxt, nxtStress: phon.slice(i + 1, nj).some(c => c === '*' || c === '!'), prevCode, stress: pendingStress, sec: pendingSec, shout: shoutLine, wordScale, wordSyl, speed, held: pendingHeld, hold: holdK, pause: (D.pause || 1) * (1 + PASSAGE.rate * passK), durs: D.durs, final: D.final, finalU: D.finalU, polyStress: D.polyStress, wordCon, wordClass: D.wordClass, finalCoda: D.finalCoda, stressLen: D.stressLen, long, longK: D.longK, nat, fin: fins[i], sfin: sfins[i], gap: gaps[i], quick: quick[i], foot: feet[i], sonClip: clips[i], pos: shape.pos[i], aside: shape.aside[i], tempo: tempo ? tempo[i] : 1, vary: vary ? vary[i] : 1 };
        curAside = shape.aside[i];
        curRound = rounds[i] && p.t !== 'V';
        let dur = segmentDuration(p, code, segCtx);

        if (p.t==='V' || p.t==='N' || p.t==='L') {
          const stressed = pendingStress; pendingStress = 0;
          // secondary stress: a vowel's own, never a pitch accent's
          const sec = p.t === 'V' && !stressed && pendingSec; if (p.t === 'V') pendingSec = false;
          const held = pendingHeld && p.t === 'V'; if (p.t === 'V') pendingHeld = false;
          let f = p.f;
          if (p.df && !(nxt && nxt.t === 'V')) f = p.df;
          // RP's L before a vowel is clear: its F2 sits 14% over GA's and NW's (VCTK's readers, consonant-habits.py)
          else if (code === 'L' && accent === 'rp') f = [f[0], f[1] * RP_L_CLEAR, f[2]];
          // Postvocalic /r/ is an r-colouring at near full voice, not a consonant
          // (else "four" is heard as "full").
          const rhotic = code === 'R' && prevP && prevP.t === 'V' && !(nxt && nxt.t === 'V');
          if (rhotic && !p.ownLiq) f = RHOTIC;
          // A vowel touching a nasal is partly nasalised (and its F1 rises).
          const nasalNext = nxt && nxt.t === 'N';
          const nasal = p.t === 'N', nasalised = nasal || prevNasal || nasalNext;
          // Ahead of a nasal only the vowel's end is (the velum drops late), so its own colour comes first;
          // after one the nasality carries over from the start. Nasalised whole, RP's long 'arms' (no R
          // between the vowel and the M) honked all through.
          const lateNasal = p.t === 'V' && nasalNext && !prevNasal;
          if (nasalised && p.t === 'V' && !lateNasal) f = [f[0]*1.07, f[1], f[2]];
          // (A pull of every vowel toward /ə/ for running speech, after Lindblom 1990, was
          // fitted on 2026-11-28 and gained almost nothing: Part 3's vowels differ from the
          // citation targets vowel by vowel, not by shrinking, so the fitted voice's own
          // targets were refitted instead: tools/voice-fit/fit-reduction.mjs.)
          // Undershoot (Lindblom), tau ~75 ms; stressed vowels resist. ⚠ Keep
          // TUNING.undershoot small: the glide already undershoots, and doubling it
          // turned "some" into "sim".
          if (p.t === 'V' && !p.to) {
            const ctx = [];
            if (prevP && (prevP.lf || prevP.f)) ctx.push(prevP.lf ? locusEq(prevP.lf, p.f, TUNING.locusEq, V.locus) : prevP.f);
            if (nxt && (nxt.lf || nxt.f)) ctx.push(nxt.lf ? locusEq(nxt.lf, p.f, TUNING.locusEq, V.locus) : nxt.f);
            if (ctx.length) {
              const loc = [0,1,2].map(k => ctx.reduce((s,c) => s + c[k], 0) / ctx.length);
              // at natural 1: evening timing must not move formant targets
              const durN = nat === 1 ? dur : segmentDuration(p, code, { ...segCtx, nat: 1 });
              let blend = Math.exp(-durN / 0.075);
              if (stressed) blend *= stressed === 2 ? 0.25 : 0.5;
              f = f.map((v, k) => v + (loc[k] - v) * blend * TUNING.undershoot);
            }
          }
          // Vowel to vowel across one consonant (Öhman 1966): an unstressed vowel already
          // leans toward the stressed vowel after it, so the schwa of "a pit" sits higher
          // and fronter than that of "a pat". A schwa leans a fifth of the way, other
          // unstressed vowels a tenth; F1 and F2 only.
          if (p.t === 'V' && !stressed && !p.to && !p.laugh && TUNING.vvCoart > 0) {
            // across a word gap too ("a pit"): skip marks and '_', then one consonant
            let c = i + 1; while (c < phon.length && (isMark(phon[c]) || phon[c] === '_')) c++;
            const cp = PH[phon[c]];
            let k = c + 1, acc = false;
            if (!cp || cp.t === 'V' || cp.t === 'P') k = phon.length;
            for (; k < phon.length && isMark(phon[k]); k++) if (phon[k] === '*' || phon[k] === '!') acc = true;
            const nv2 = acc && phOf(phon[k]);
            if (nv2 && nv2.t === 'V' && nv2.f) {
              const w = (code === 'AX' ? 0.2 : 0.1) * TUNING.vvCoart;
              f = [f[0] + (nv2.f[0] - f[0]) * w, f[1] + (nv2.f[1] - f[1]) * w, f[2]];
            }
          }
          // Effort per syllable (Lombard): a pushed syllable opens the jaw, so F1 rises
          // with the loudness and pressing the accent already gives it.
          if (p.t === 'V' && stressed) f = [f[0] * (1 + (stressed === 2 ? (shoutLine ? 0.07 : 0.05) : 0.02)), f[1], f[2]];
          // A glide is defined by its slow RELEASE, set on the following vowel; /l/ snaps.
          const release = p.t === 'V' ? GLIDE_RELEASE[prevCode] : 0;
          const dark = p.df && f === p.df;
          setF(t, f, nasalised, rhotic ? 0.018 : release || (dark ? 0.016 : p.tc));
          if (nasal) {
            nzero.frequency.setTargetAtTime(p.az, t, 0.008);
            nzero.gain.setTargetAtTime(-22, t, 0.010);
            if (closure && TUNING.nasalMurmur > 0) closure.setTargetAtTime(TUNING.nasalMurmur, t, 0.008);
          } else if (code === 'L') {
            // a lateral's mild zero near 2.3 kHz keeps /l/ from reading as a nasal
            nzero.frequency.setTargetAtTime(2300 * fshift, t, 0.008);
            nzero.gain.setTargetAtTime(-9, t, 0.010);
          } else {
            // ⚠ Set the zero's frequency too, aimed at the touching nasal, or the
            // notch sits wherever the last nasal left it.
            const az = (nasalNext && nxt.az) || (prevNasal && prevP && prevP.az) || 1000;
            const nt = lateNasal ? t + dur * 0.6 : t;
            if (nasalised) nzero.frequency.setTargetAtTime(az, nt, 0.020);
            if (lateNasal) nzero.gain.setTargetAtTime(0, t, 0.020);
            nzero.gain.setTargetAtTime(nasalised ? -7 : 0, nt, 0.020);
          }
          let vg = p.t==='V' ? (stressed === 2 ? (shoutLine ? 1.4 : 1.25) : stressed ? 0.95 : sec ? 0.72 + 0.12 * TUNING.secondary : 0.72) : rhotic ? 0.85 : code === 'L' ? 0.5 : 0.6;
          vg *= p.t === 'V' && stressed ? D.loud : 1 + (D.loud - 1) * 0.5;
          vg *= 1 - whisperAmt;   // a whisper has no voicing; breath carries it (below)
          // Devoicing: an unstressed vowel between voiceless obstruents ("potato")
          // is mostly whispered; breath fills in.
          const voicelessBefore = prevP && (prevP.t==='F'||prevP.t==='S'||prevP.t==='H') && !prevP.vd;
          const voicelessAfter  = nxt   && (nxt.t==='F'  ||nxt.t==='S'  ||nxt.t==='H')   && !nxt.vd;
          const devoiced = p.t==='V' && !stressed && voicelessBefore && voicelessAfter;
          if (devoiced) vg *= 0.35;
          if (p.laugh) vg *= 0.7;   // a laugh's pulse: half breath
          const rx = relaxAt((t - phraseT0) / (phraseDur[phraseIx] || totalDur));
          vg *= 1 - 0.12 * rx;
          // Loudness falls across a sentence, and drops after its nucleus (Pierrehumbert
          // 1979; ~3-6 dB first accent to last). In dB: LOUD's, or a voice's own fitted
          // `loudFall`, `postNuc` and `unaccFall` (tools/voice-fit/fit-loud.mjs).
          const lpos = Math.max(0, Math.min(1, (t - phraseT0) / (phraseDur[phraseIx] || totalDur)));
          const fallK = p.t === 'V' && stressed ? 1 : (V.unaccFall ?? LOUD.unacc);   // the accents fall; the small words mostly don't
          // An unstressed syllable of a stressed word stays near its stress's level; the small words
          // carry the contrast. Inside a word David's stressed vowel was 2.7 dB over the others and the
          // voice's 4.7, with the line's accented-over-unaccented the same in both (4.4 and 4.3).
          const wordUn = p.t === 'V' && !stressed && inWord[i] && TUNING.wordUnst > 0;
          // (TUNING.wordUnst: the dB of a voice's unaccDb such a syllable is spared)
          if (p.t === 'V' && !stressed && V.unaccDb) vg *= 10 ** (-Math.max(0, V.unaccDb - (wordUn ? TUNING.wordUnst : 0)) / 20);   // a fitted voice's own accent contrast
          vg *= 10 ** (-((V.loudFall ?? LOUD.fall) * fallK * lpos + (afterNuc ? (V.postNuc ?? LOUD.post) : 0)) * TUNING.loudFall * nat / 20);
          // Hard onset (Pierrehumbert & Talkin 1992; Dilley et al. 1996): a word that starts
          // on a vowel is begun with a glottal catch when it starts a phrase or carries the
          // accent ("I *am*", "*and* then"), and lightly across a hiatus ("the apple").
          // Voicing snaps on instead of fading in, after a short closure mid-phrase, with a
          // few creaky pulses. Taken out of the vowel's own time, so the timing is unmoved.
          let hard = p.t === 'V' && !p.ownLiq ? hardOnset(i, stressed) * TUNING.hardOnset * nat : 0;
          // the article "a", a lone unstressed schwa, is too short to carry a catch and its creak
          if (hard > 0 && !stressed && code === 'AX' && nxt && nxt.t === 'P') hard *= TUNING.hardSchwa;
          if (hard > 0) {
            // a closure only after a break (1); mid-phrase (under 1) the voicing snaps on
            // from where it is, never through zero, or each catch is a seam between words
            const gap = hard >= 1 && t - t0 > 0.05 ? Math.min(0.025, dur * 0.2) : 0;
            if (gap > 0) voiced.gain.setTargetAtTime(0, t, 0.003);
            voiced.gain.setTargetAtTime(vg, t + gap, 0.004);
            if (creakP && !asks) {   // a question's onset is sharp but not creaky: it keeps no creak at all
              creakP.setTargetAtTime(Math.min(1, 0.75 * hard), t + gap, 0.004);
              creakP.setTargetAtTime(0, t + gap + Math.min(0.04, dur * 0.3), 0.012);
            }
          // After a released stop the vowel comes in at once: the voice's stop releases measured
          // 3.5-4.5 dB under David's, the vowel ramping in where his starts on the release
          } else voiced.gain.setTargetAtTime(vg, t, TUNING.attack > 0 && prevP && prevP.t === 'S' ? 0.004 : 0.012);
          // Syllable envelope: decay through the back half (a held nucleus barely sags).
          const drawn = long && p.t === 'V';
          if (p.t === 'V' && !drawn) voiced.gain.setTargetAtTime(vg * (held ? 0.95 : 0.86), t + dur * (held ? 0.8 : 0.55), held ? 0.08 : 0.05);
          // Frication shut during a sonorant; breath runs through the tract instead.
          noiseG.gain.setTargetAtTime(0, t, 0.010);
          const aspV = devoiced ? ASP_H * 0.8 : p.laugh ? ASP_H * 0.6 : ((V.breath * TUNING.breath + D.breath) * (1 + 1.5 * rx) + 0.004 * rx) * BREATH_K * nat;
          aspG.gain.setTargetAtTime(aspV + (ASP_H * (p.t === 'V' ? 1 : 0.6) - aspV) * whisperAmt, t, 0.01);
          // A sonorant straight after a voiceless consonant in its word starts voiceless, the breath of the
          // consonant running on through it ("play", "tree", "quick", "snow"): David's /l r w j m n/ there were
          // unvoiced on 41-46% of their frames, the voice's 3-7% (TUNING.edgeDevoice). Less after a fricative,
          // which has no aspiration to carry over.
          if (TUNING.edgeDevoice > 0 && (p.t === 'N' || p.t === 'L') && vlObs(prevP) && !p.ownLiq) {
            let j = i - 1; while (j >= 0 && isMark(phon[j])) j--;
            if (j >= 0 && !isGap(phon[j])) {
              const share = Math.min(0.8, (prevP.t === 'S' && prevCode !== 'TQ' ? 0.55 : 0.35) * (code === 'W' || code === 'Y' ? 1.5 : 1) * TUNING.edgeDevoice);
              voiced.gain.setTargetAtTime(0, t, 0.004);
              voiced.gain.setTargetAtTime(vg, t + dur * share, 0.012);
              aspG.gain.setTargetAtTime(ASP_H * 0.5 * TUNING.aspiration, t, 0.004);
              aspG.gain.setTargetAtTime(aspV, t + dur * share, 0.012);
            }
          }
          if (p.t === 'V') {
            const nuc = pendingNuc; pendingNuc = null;
            curContrast = pendingContrast; pendingContrast = false;
            const frac = (t - phraseT0) / (phraseDur[phraseIx] || totalDur);
            // The boundary tone goes on the last vowel before a break, whatever ends the
            // word: keyed on the next sound, "today," rose and "it," didn't.
            curSag = sags[i]; curPost = inWord[i] === 2 && TUNING.wordUnst > 0;
            // The pitch heads for this syllable's target from its first consonant, not its vowel
            // (Xu's target approximation runs over the whole syllable): the voice moved its pitch
            // inside the vowel, 0.20 semitones a frame against David's 0.15, starting each vowel
            // 0.75 semitones off its middle after a sonorant where his started on it
            // (tools/voice-fit/measure-micro.mjs). Never over a pause, never from a vowel.
            const lead = TUNING.onsetLead > 0 && prevP && prevP.t !== 'V' && prevP.t !== 'P' ? Math.min(0.08, Math.max(0, t - prevStart)) * TUNING.onsetLead : 0;
            const fv = pitchAt(t, frac, stressed, f[0], fins[i] || null, nuc, held || drawn ? 0 : dur, lead);
            lastVowelT = t; lastVowelDur = dur;
            // Worklet tension: accents press, the phrase end relaxes, a shout stays pressed.
            if (tense) {
              let m = stressed === 2 ? 0.7 : nuc || held ? 0.78 : stressed ? 0.86 : sec ? 1.08 - 0.12 * TUNING.secondary : 1.08;
              if (p.laugh) m *= 1.8;   // a laugh's pulse is breathy, open folds
              const pos = Math.max(0, Math.min(1, frac - declOff));
              m *= 1 + 0.55 * pos * pos;
              m *= (fv / F0) ** 0.35;
              if (shoutLine) m = Math.min(m, 0.6);
              tense.setTargetAtTime(rd0 * m ** nat, t, 0.03);
              // statement-final creak over the back of the last vowel
              let j = i + 1, lastV = true;
              for (; j < phon.length && !isTerm(phon[j]); j++) if (VOWELS.has(phon[j])) { lastV = false; break; }
              const ender = lastV ? phon[j] : null;
              if (lastV && (ender ? ender !== '_Q' && ender !== '_QW' : !asks)) {
                const cr = TUNING.creak * D.creak * nat;
                if (cr > 0) creakP.setTargetAtTime(Math.min(1, cr), t + dur * 0.4, 0.04);
              }
            }
            // the held nucleus climbs, then eases at the end
            if (held && D.e > 0.3 && !drawn) {
              glot.frequency.setTargetAtTime(pq(fv * mix(1 + 0.1 * D.e)), t + dur * 0.3, 0.06);
              glot.frequency.setTargetAtTime(pq(fv * mix(1 + 0.03 * D.e)), t + dur * 0.85, 0.08);
            }
            // A drawn-out vowel: sold, it climbs 2-4 semitones, wavers (jit2), swells
            // and brightens; unsold, it sags. A steady one is an organ note.
            if (drawn) {
              const sold = D.e > 0 || phraseBang[phraseIx] > 0;
              // unsold, at least a lilt under the target: with a fixed 2 semitones, a voice of wide
              // lilt fell further on a plain "No." than on a grieving "Noooo."
              const peak = sold ? 2 ** ((1.5 + 1.0 * Math.max(0, D.e) + 0.5 * phraseBang[phraseIx]) * nat / 12) : Math.min(2 ** (-2 * nat / 12), 1 - lilt * nat);
              glot.frequency.setTargetAtTime(pq(fv * peak), t + 0.03, dur * 0.12);
              if (sold) glot.frequency.setTargetAtTime(pq(fv * peak * mix(1 + 0.025 * Math.max(0.4, D.e))), t + dur * 0.45, dur * 0.25);
              glot.frequency.setTargetAtTime(pq(fv * peak * mix(sold ? 0.96 : 0.92)), t + dur * 0.86, 0.05);
              const wob = F0 * VIBRATO * (sold ? 0.6 + 0.4 * Math.max(0, D.e) : 0.4) * nat;
              jit2G.gain.setTargetAtTime(wob, t + dur * 0.18, dur * 0.12);
              jit2G.gain.setTargetAtTime(0, t + dur * 0.9, 0.04);
              const swell = sold ? 1.18 + 0.06 * phraseBang[phraseIx] : 1.0;
              voiced.gain.setTargetAtTime(vg * swell, t + dur * 0.1, dur * 0.18);
              voiced.gain.setTargetAtTime(vg * (sold ? 1.05 : 0.8), t + dur * 0.85, 0.06);
              if (sold && nat > 0) tilt.frequency.setTargetAtTime(nat === 1 ? TUNING.tiltEmph * D.bright * 1.1 : (TUNING.tiltPlain + (TUNING.tiltEmph * 1.1 - TUNING.tiltPlain) * nat) * mix(D.bright), t + dur * 0.1, dur * 0.2);
            }
          }
          // a held diphthong glides at the END
          if (p.to) setF(t + (drawn ? Math.max(dur * 0.62, dur - 0.16) : dur * 0.62), p.to, false, 0.018);
          // r-colour the back half of a vowel before a syllable-final /r/
          else if (p.t === 'V' && nxtCode === 'R' && !VOWELS.has(nextSound(phon, nj + 1))) {
            setF(t + dur * (drawn ? 0.85 : 0.55), [f[0], (f[1] + RHOTIC[1]) / 2, (f[2] + RHOTIC[2]) / 2], false, 0.03);
          }
          // a short vowel drifts toward its end target (PH `vs`) through its middle
          else if (p.vs && TUNING.visc > 0 && !rhotic) {
            // timed off the natural-1 length: `natural` evens timing, never formants
            const v = TUNING.visc, dN = nat === 1 ? dur : segmentDuration(p, code, { ...segCtx, nat: 1 });
            setF(t + dN * 0.2, f.map((x, k) => x * (1 + (p.vs[k] - 1) * v)), nasalised, Math.max(0.02, dN * 0.3));
          }
          // VC TRANSITION: into a stop or affricate, the formants head for its locus while the voice
          // still sounds; the closure's own move happens in silence and carries nothing.
          if (TUNING.vcTrans > 0 && p.t === 'V' && nxt && nxt.lf && (nxt.t === 'S' || nxt.stopFirst) && !nxt.gq) {
            const end = p.to || f, lfN = locusEq(nxt.lf, end, TUNING.locusEq, V.locus), kk = Math.min(1, TUNING.vcTrans);
            const tl = Math.min(0.05, dur * 0.35);
            setF(t + dur - tl, [0, 1, 2].map(j => end[j] + (lfN[j] - end[j]) * kk), nasalised, tl * 0.45);
          }
          t += dur;
        } else if (p.t==='H') {
          // /h/ is the following vowel, breathed through widened formants.
          const finalH = !nxt || nxt.t === 'P';
          nzero.gain.setTargetAtTime(0, t, 0.02);
          noiseG.gain.setTargetAtTime(0, t, 0.006);
          // Between voiced sounds in a phrase the folds keep going: /h/ is breathy voice, [ɦ]
          // ("ahead", "the hat", "his head"), not a gap (Pierrehumbert and Talkin 1992). David
          // voices about half his /h/; the voice broke voicing on 96% of them, and each one
          // cut the line like a word break. A stressed /h/ ("the HAT") stays voiceless: with
          // it voiced too, the voice voiced 80% to David's half.
          const hAcc = phon[i + 1] === '*' || phon[i + 1] === '!';
          const hv = TUNING.lenite > 0 && !finalH && !hAcc && nxt && nxt.t === 'V' && voicedRun(phon, i, prevP);
          voiced.gain.setTargetAtTime(hv ? 0.38 * TUNING.lenite : 0, t, 0.010);
          if (hv && tense) tense.setTargetAtTime(Math.min(2.7, rd0 * 1.8), t, 0.01);
          setF(t, (nxt && nxt.f) || [600, 1200, 2400], true, 0.012);
          aspG.gain.setTargetAtTime(ASP_H * TUNING.hLevel * TUNING.aspiration * (finalH ? TUNING.finalTaper : 1) * (hv ? 0.8 : 1), t, 0.010);
          micro = 1.015;
          t += dur;
          aspG.gain.setTargetAtTime(0, t, 0.012);
        } else if (p.t==='F') {
          nzero.gain.setTargetAtTime(0, t, 0.02);
          aspG.gain.setTargetAtTime(0, t, 0.006);
          // An affricate is a closure, then noise that snaps on (else /tʃ/ reads as /ʃ/).
          // /dʒ/ between voiced sounds voices through as /b d g/ do (TUNING.vbar): David's 'engine',
          // 'soldiers' and 'did you' broke voicing on 29%, the voice's on every one
          const jhRun = p.stopFirst && p.vd && TUNING.vbar > 1 && voicedRun(phon, i, prevP);
          if (p.stopFirst) {
            if (p.vd) { murmur(t, lf); voiced.gain.setTargetAtTime(VBAR * (jhRun ? TUNING.vbar : 1), t, 0.006); }
            else { if (lf) setF(t, lf, false, 0.012); voiced.gain.setTargetAtTime(0, t - vlOff(t), 0.005); }
            noiseG.gain.setTargetAtTime(0, t, 0.005);
            t += AFFRICATE_CLOSURE;
          }
          // ⚠ Schedule Q, never assign `Q.value` (that applies now, to the whole line).
          setNoiseBand(p.nf, p.nq||3, t, 0.004, p.fl || 0);
          let fam = (p.ng ?? 0.3) * (p.sib ? TUNING.sibilance : TUNING.friction) * (p.lf === PAL ? TUNING.shLevel : 1);
          // A final fricative is quieter and stops sooner (nothing masks its tail).
          const finalF = !nxt || nxt.t === 'P';
          if (finalF) fam *= TUNING.finalTaper;
          // /ð/ after a voiced sound in running speech is mostly voice with little hiss, often
          // an approximant ("in the", "and that"): David's broke voicing on 27%, the voice's 41%.
          // The tract stays open (no murmur), so the voice carries through.
          // ... and /v/ likewise: David's /v/ and /ð/ centred near 1.9 kHz, mostly voice; the
          // voice's at 4.1 and 3.6 kHz, mostly noise (tools/voice-fit/measure-consonants.mjs)
          // /ð/ in any context but straight after a pause (his were nearly vowel-loud, -3.4 dB,
          // wherever they fell); /v/ only between voiced sounds, and with less voice and more
          // of its hiss than /ð/, or it came out louder and lower than his
          const isV = code === 'V';
          const afterPause = (() => { let j = i - 1; while (j >= 0 && isMark(phon[j])) j--; return j < 0 || isBreak(phon[j]); })();
          // Edge devoicing (TUNING.edgeDevoice): a /v ð z ʒ/ after a voiceless sound or a pause comes in
          // late, and before a pause goes early. David's were unvoiced on 81% of their frames after a
          // voiceless sound ("at the"), 71% after a pause and 95% before one; the voice's 2, 0 and 29%.
          const vlPrev = !afterPause && prevP && (prevP.t === 'F' || prevP.t === 'S') && !prevP.vd;
          const edgeOn = TUNING.edgeDevoice > 0 && p.vd && !p.stopFirst && !(isLong(phon[i - 1]));
          const devIn = edgeOn && (vlPrev || afterPause) ? Math.min(0.95, 0.85 * TUNING.edgeDevoice) : 0;
          const devOut = edgeOn && beforeBreak(i) ? Math.min(0.95, 0.9 * TUNING.edgeDevoice) : 0;
          const dhLen = TUNING.lenite > 0 && !(devIn > 0 && vlPrev) && !(devOut > 0) && (code === 'DH' ? !afterPause : isV && voicedRun(phon, i, prevP));
          if (dhLen) fam *= (1 - (isV ? 0.25 : 0.5) * TUNING.lenite) * (isV ? 1 : TUNING.dhHiss);
          noiseG.gain.setTargetAtTime(fam, t, p.stopFirst ? 0.002 : 0.014);
          // voiced fricative: weak voicing through a near-closed tract
          if (dhLen) { if (lf) setF(t, lf, false, 0.012); voiced.gain.setTargetAtTime(VFRIC + ((isV ? 0.18 : TUNING.dhVoice) - VFRIC) * TUNING.lenite, t, 0.010); }
          else if (p.vd) {
            murmur(t, lf, 0.10);
            const vf = VFRIC * (jhRun ? TUNING.jhVoice : p.stopFirst ? 1 : TUNING.zVoice);
            const on = t + dur * devIn, off = t + dur * (1 - devOut);
            if (devIn > 0) voiced.gain.setTargetAtTime(0, t - vlOff(t), 0.006);
            if (on < off) voiced.gain.setTargetAtTime(vf, on, 0.010);
            if (devOut > 0) voiced.gain.setTargetAtTime(0, Math.max(on, off), 0.008);
          }
          else {
            if (lf) setF(t, lf, false, 0.012);   // place cue
            voiced.gain.setTargetAtTime(0, t - vlOff(t), 0.008);
          }
          micro = p.vd ? 0.985 : 1.015;   // voiced obstruent drags F0 down, voiceless lifts it
          t += dur;
          // The exponential overhang is the breathy tail: cut it at an edge.
          noiseG.gain.setTargetAtTime(0, t, 0.02 * (finalF ? TUNING.finalTaper ** 2 : 1));
        } else if (p.t==='S' && (code === 'DX' || code === 'DT') && TUNING.lenite > 0) {
          // A flap is a tap, not a closure: the tongue flicks the ridge and the voice runs
          // through it with a dip ("water", "a lot of"). As a stop's closure (a voice bar, F1
          // only) it broke voicing on half of them against David's fifth.
          nzero.gain.setTargetAtTime(0, t, 0.02);
          aspG.gain.setTargetAtTime(0, t, 0.004);
          noiseG.gain.setTargetAtTime(0, t, 0.004);
          if (lf) setF(t, lf, false, 0.006);
          voiced.gain.setTargetAtTime(0.6 - 0.35 * TUNING.lenite, t, 0.005);
          micro = 0.99;
          t += dur;
        } else if (p.t==='S') {
          // Closure: silence, or a voice bar through a closed tract (murmur). F2/F3
          // travel to the locus either way.
          nzero.gain.setTargetAtTime(0, t, 0.02);
          aspG.gain.setTargetAtTime(0, t, 0.004);
          noiseG.gain.setTargetAtTime(0, t, 0.004);
          // The burst's band is set here, in the silence. Set at the release it glided over the
          // 5 ms tracks from the sound before (an /s/'s 5 kHz), and every burst came out bright:
          // a /k/ meant at 1.4 kHz peaked near 2.7, and the recogniser heard /t/ (2026-12-06).
          // A velar's follows the next vowel's F2, or with none after, the vowel before's.
          const nv = nxt && nxt.t === 'V' ? nxt : null;
          const pv = !nv && prevP && prevP.t === 'V' ? prevP : null;
          const bandF = p.lf === VEL && (nv || pv) ? Math.max(1400, Math.min(3300, (nv || pv).f[1] * 1.12)) : p.nf;
          setNoiseBand(bandF, (p.bq ?? 2) * (p.lf === VEL ? TUNING.velQ : 1), t + 0.015, 0, p.fl || 0);
          // Between voiced sounds a /b d g/ voices through its closure: David's level hardly dips
          // (6 ms under the vowels' minus 20 dB, the voice's 23 at the plain bar), and each dip
          // was a seam. (TUNING.vbar, a multiple of VBAR.)
          const vbar = p.vd && TUNING.vbar > 1 && voicedRun(phon, i, prevP) ? TUNING.vbar : 1;
          if (p.vd) {
            murmur(t, lf); voiced.gain.setTargetAtTime(VBAR * vbar * Math.min(1, p.vd * 2.5), t, 0.006);
            // before a voiceless sound the bar dies early ("good time"): David's /b d g/ there were
            // unvoiced on 49% of their frames, the voice's 17% (TUNING.edgeDevoice)
            if (TUNING.edgeDevoice > 0 && vlObs(soundAfter(i))) voiced.gain.setTargetAtTime(0, t + dur * 0.6 * (1 - 0.7 * Math.min(1, TUNING.edgeDevoice)), 0.006);
          }
          else { if (lf) setF(t, lf, false, 0.012); voiced.gain.setTargetAtTime(0, t - vlOff(t), 0.004); }
          // A /p t k/ closure is held longer (TUNING.closeK): David's silence ran 81 ms to the
          // voice's 48, which spent the time on the vowels and evened the rhythm out
          t += dur * 0.6 * (p.vd ? 1 : D.closeK);
          // ⚠ Unreleased only before another stop, never before a pause (a final
          // "ct" would vanish). This path skips the loop tail, so it must update prev*.
          const timing = stopTiming(p, segCtx);
          if (timing.unreleased) {
            t += 0.02; prevNasal = false; prevP = p; prevCode = code; continue;
          }
          // release from the locus with full resonances
          setF(t, lf || [400, 1500, 2500], !p.vd, 0.004);
          // Burst (bq/bd/bg); a velar's follows the next vowel's F2.
          const bk = p.lf === VEL ? TUNING.burstVel : p.lf === LAB ? TUNING.burstLab : 1;
          noiseG.gain.setTargetAtTime(BURST * (p.bg ?? 1) * bk * TUNING.aspiration, t, 0.0015);
          t += (p.bd ?? 20) * (p.lf === VEL ? TUNING.velBd : 1) / 1000;
          noiseG.gain.setTargetAtTime(0, t, 0.006);
          // Aspiration through the tract, moving to what follows. Unaspirated after
          // /s/ (stopTiming); before a liquid the breath goes through the liquid.
          const asp = timing.asp * (nv ? 1 : TUNING.finalAsp);
          const preLiquid = nxt && nxt.t === 'L';
          if (p.vd) {
            voiced.gain.setTargetAtTime(0.3, t, 0.005);
          } else {
            setF(t, preLiquid ? (nxt.df || nxt.f) : (nv ? nv.f : (lf || [500, 1500, 2500])), true, preLiquid ? 0.020 : 0.015);
            aspG.gain.setTargetAtTime(ASP_STOP * TUNING.aspiration, t, 0.004);
            aspG.gain.setTargetAtTime(0, t + asp, 0.010);
          }
          micro = p.vd ? 0.985 : 1.015;
          t += asp;
        } else if (p.t==='P') {
          if (creakP) creakP.setTargetAtTime(0, t, 0.02);
          if (isTerm(code)) { phraseIx++; phraseT0 = t + dur/speed; declOff = 0; }
          // a minor break gives back half the declination
          else if (p.minor) declOff += Math.max(0, (t - phraseT0) / (phraseDur[phraseIx] || totalDur) - declOff) * 0.5;
          if (code !== '_') { afterNuc = null; downN = 0; lastPeak = 1; }
          pendingStress = 0;
          // ⚠ A word juncture relaxes the voice, never cuts it (else robot gaps), and
          // keeps prevP/prevCode so coarticulation crosses it.
          wordSyl = sylFrom(phon, i + 1); wordScale = sylScale(wordSyl); wordCon = strongFrom(phon, i + 1);
          const junctureOnly = code === '_';
          // LINKING. After a word that ends on a vowel, nasal, liquid or glide, the juncture
          // holds that sound for its time and touches nothing: "barn and" runs on as one
          // stretch of voice, the slight word-final lengthening real speech has. Switching the
          // nasal zero off and the voice down inside a held /n/ or /l/ left 30 ms that was
          // neither, and the next vowel came in like a splice: after a sonorant the voice
          // broke voicing at 48% of vowel-initial words to David's 10%.
          const linked = junctureOnly && TUNING.lenite > 0 && prevP && (prevP.t === 'V' || prevP.t === 'N' || prevP.t === 'L');
          // After an obstruent the gap holds that sound too (TUNING.juncture): a fricative keeps
          // its hiss, a voiceless stop its silence, and a voiced stop's release lets go of the
          // voice. The old relaxed voice (0.45, no hiss, the tract at the consonant's locus) put
          // a short vowel after every such word: Whisper heard "stuffed chair" as "stuff cares"
          // and "days a" as "days the". Holding the obstruent took 3 to 4 points of word error off
          // the gate set's rolled voices and 11 off the fitted one (docs/proposals/oracle-clarity.md).
          const heldObs = junctureOnly && !linked && TUNING.juncture > 0 && prevP && (prevP.t === 'F' || prevP.t === 'S');
          if (heldObs) {
            if (prevP.t === 'S' && prevP.vd) voiced.gain.setTargetAtTime(0, t, 0.012);
          } else if (!linked) {
            // after a voiceless sound the voice is already off and stays off until the next word's
            // own voicing: raising it here put a flicker of voice between "kept" and "the" that
            // split the gap in two (TUNING.edgeDevoice)
            const keepOff = TUNING.edgeDevoice > 0 && vlObs(prevP);
            voiced.gain.setTargetAtTime(junctureOnly && !keepOff ? 0.45 : 0, t, junctureOnly ? 0.012 : 0.02);
            // tapered like a final fricative, or it sighs across the boundary
            noiseG.gain.setTargetAtTime(0, t, 0.02 * TUNING.finalTaper ** 2);
            aspG.gain.setTargetAtTime(0, t, 0.02 * TUNING.finalTaper ** 2);
            nzero.gain.setTargetAtTime(0, t, 0.02);
          }
          // A quiet breath in over the back of a long break, if six or more syllables follow
          // and BREATH_GAP has passed since the line began or the last breath: people breathe
          // every few seconds, not at every full stop. It sits inside the pause, so timing and
          // the broadcast hold don't move.
          if (TUNING.inhale > 0 && p.d >= 250 && dur > 0.15 && t - lastBreath >= BREATH_GAP
              && phon.slice(i + 1).filter(c => VOWELS.has(c)).length >= 6) {
            const at = t + dur * 0.4, len = Math.min(0.25, dur * 0.45);
            setF(at, [600, 1200, 2400], false, 0.01);
            aspG.gain.setTargetAtTime(ASP_BREATH_IN * 0.45 * TUNING.inhale * nat, at, 0.04);
            aspG.gain.setTargetAtTime(0, at + len, 0.03);
            inhales++; lastBreath = at;
          }
          // where the voice last stopped for a written break: the end contour goes here
          if (voicedEnd === null) voicedEnd = t;
          // ⚠ `dur` is already speed-adjusted: don't divide again.
          t += dur;
        }
        prevNasal = p.t === 'N';
        if (code !== '_') { prevP = p; prevCode = code; prevStart = phStart; }
      }
      const end = t + 0.08;
      if (P.s) P.s.end = end;   // the speaker's gap is counted from here
      // `est` lets a gate hold the two timing callers to each other
      if (trace) trace.push({ p: 'END', at: t - t0, est: estimateDuration(phon, speed, undefined, D) - 0.08 });
      voiced.gain.setTargetAtTime(0, end, 0.02);
      if (creakP) creakP.setTargetAtTime(0, end + 0.05, 0.02);
      // Noise cuts fast at the end; a fade would be a whisper.
      noiseG.gain.setTargetAtTime(0, end, 0.02 * TUNING.finalTaper ** 2);
      aspG.gain.setTargetAtTime(0, end, 0.02 * TUNING.finalTaper ** 2);
      // Terminal contour as a target (re-anchoring erases the contour); a yes/no question rises.
      // ⚠ Anchor it on the last voiced sound, not on `end`: `end` sits after the closing
      // pause, so the fall (and the creak) used to land in silence and a statement
      // ended on its last accent, which often scooped up and sounded like a question.
      const lastK = phraseK[phraseK.length - 1] ?? 1;
      const vEnd = voicedEnd ?? t;
      glot.frequency.setTargetAtTime(
        // (a question ends at least a semitone over its nucleus, which its boundary tone lifts too)
        pq(rise ? Math.max(F0 * lastK * (1 + lilt * 1.9), qNucF * 2 ** (1 / 12)) : F0 * lastK * (1 - V.decl * D.decl * nat) * mix(trail ? 0.88 : 0.94) * (V.termK ?? TUNING.termK)),
        // ... and after the last vowel's own targets, or they override it: a question's rise
        // was set 180 ms before the voice stopped, the last vowel's pitch came later, and the
        // question ended falling (-1.2 semitones to David's +1.8)
        (rise && qNucT != null) ? qNucT : Math.max(t0, vEnd - 0.18, rise ? lastVowelT + 0.4 * lastVowelDur : t0), (rise && qNucT != null) ? Math.max(0.05, (vEnd - qNucT) / 2) : 0.06);
      // Statement-final creak; not on questions, floored above a growl.
      const creak = TUNING.creak * D.creakEnd * nat;
      if (!asks && creak > 0) {
        // how far the creak drops the pitch: a voice's `creakDrop` scales it (David's statements
        // end 2.2 semitones under his median, the voice's at 3.6 with the whole drop)
        const cf = Math.max(0.55, 1 - 0.30 * creak * (V.creakDrop ?? 1));
        // ⚠ Carry the trail factor through, or creak erases the terminal contour.
        // see docs/systems-procedural-audio.md#creak-was-erasing-the-terminal-contour
        glot.frequency.setTargetAtTime(pq(F0 * lastK * cf * (trail ? 0.94 : 1)), Math.max(t0, vEnd - 0.07), 0.035);
        // roughen the flutter (the waver stays off: alone it's vibrato)
        const cj = Math.max(t0, vEnd - 0.07);
        jitG.gain.setTargetAtTime(F0 * V.jitter * JIT_K * D.jitter * (1 + 4 * creak), cj, 0.03);
      }
      const src = [glot, nz, lfo, jit, jit2, shim];
      if (growlOsc) src.push(growlOsc);
      if (growl2Osc) src.push(growl2Osc);
      if (rmodOsc) src.push(rmodOsc);
      src.forEach(n => n.start(t0, n._off || 0));
      src.forEach(n => n.stop(end+0.1));
      // Worklet handoff: sample the recorders into tracks.
      let wkNode = null, sibOut = null;
      const perf = P;                                        // (the block below has a P of its own)
      if (wk) {
        const frames = Math.ceil((end + 0.1 - t0) / WK.frame) + 1, NP = WK_TRACK.length;
        const tracks = new Float32Array(frames * NP);
        const P = {
          f0: glot.frequency, jitA: jitG.gain, jitB: jit2G.gain, av: voiced.gain, ah: aspG.gain, af: noiseG.gain,
          f1: forms[0].frequency, f2: forms[1].frequency, f3: forms[2].frequency, f4: forms[3].frequency,
          q1: forms[0].Q, q2: forms[1].Q, q3: forms[2].Q, q4: forms[3].Q,
          nf: nbp.frequency, nq: nbp.Q, nzf: nzero.frequency, nzdb: nzero.gain, tilt: tilt.frequency, closure,
          rd: tense, creak: creakP, fb: bandG.gain, ff: flatG.gain,
        };
        WK_TRACK.forEach((key, col) => P[key].sample(t0, frames, WK.frame, tracks, col, NP));
        if (plist && plist.length && V.pitchNet) applyPitchNet(V.pitchNet, plist, tracks, frames, WK.frame, NP);
        const lam = V.pitchFlow ?? TUNING.pitchFlow;
        if (lam > 0) flowPitch(tracks, frames, WK.frame, NP, lam);
        for (const [at, st] of microEv) {
          for (let fi = Math.max(0, Math.round(at / WK.frame)), n = 0; fi < frames && n < 30; fi++, n++) {
            if (tracks[fi * NP] > 0) tracks[fi * NP] *= 2 ** (st * Math.exp(-n * WK.frame / TUNING.microTau) / 12);
          }
        }
        if (plist && plist.length && fnet) applyFormantNet(fnet, plist, tracks, frames, WK.frame, NP);
        if (plist && plist.length && snet) applySourceNet(snet, plist, tracks, frames, WK.frame, NP);
        if (plist && plist.length && cnet) applyConsonantNet(cnet, plist, tracks, frames, WK.frame, NP);
        if (SB) {
          // After the presence peak, which was tuned for the formant synth.
          sibOut = c.createGain(); sibOut.gain.value = master.gain.value; sibylEffort(c, sibOut, D.e, _sib.effort).connect(comp);
          let line = { tracks, frames, frame: WK.frame, trace: trace.slice() };
          // A person's timing and tune in place of the rules'. It's as long as it was, so `end`, the queue and whatever
          // holds for the line are still right; the caller's trace gets the new times, so mouths and captions follow.
          if (_sib.tune && TUNING.learned > 0 && opt.learned !== false && D.e <= TUNING.learnedMax && !(V.sell > TUNING.learnedMax)) {
            const began = performance.now(), plan = _sib.plan[SB.sex], own = V.lilt / (accent === 'rp' ? RP_TUNE.lilt : 1) / (plan.voice.lilt || 0.235);
            try {
              line = _sib.tune.deliver(line, { mix: SB.mix, NP, av: WK_TRACK.indexOf('av'),
                hz: plan.register * F0 / V.f0,                      // a mood's register, and the line's own drift
                // People who raise their voices swing it half as wide again, to about 3.6 semitones: 1.6 times the network's.
                range: Math.max(0.75, Math.min(1.35 + 0.35 * Math.max(0, D.e - 0.15), Math.sqrt(own) * D.range * perf.range)), hold: D.e > 0.15 ? TUNING.learnedHold : 0, build: D.e >= 0.35 ? TUNING.build * D.e : 0,
                seed: `${opt.seed || ''}|${text}${perf.on ? `|${perf.n}` : ''}` });
              line.trace.forEach((x, k) => { trace[trace.length - line.trace.length + k].at = x.at; });
              _sib.think = Math.max(_sib.think * 0.9, Math.min(0.1, (performance.now() - began) / 1000));
            } catch (e) { console.warn('[sibyl] delivery:', e && e.message); _sib.tune = null; }
          }
          line.effort = Math.max(-1.5, Math.min(2.5, SIBYL_EFFORT * D.e + (+DV?.effort || 0)));
          line.swell = D.e >= 0.35 ? TUNING.swell * D.e : 0; line.punch = D.e >= 0.35 ? TUNING.punch * D.e : 0;
          const stop = playSibyl(c, SB, line, t0, end, sibOut, SBmods, hushed);
          src.length = 0;
          src.push(lfo, { stop: (when) => { if (when === undefined) stop(); } });
        } else {
        let node;
        try {
          node = new global.AudioWorkletNode(c, 'oracle-voice', { numberOfInputs: 0, numberOfOutputs: 1,
            outputChannelCount: [1], processorOptions: { seed: (hashName(String(opt.seed || text)) >>> 0) || 1 } });
        } catch (e) {
          _wkState.set(c, false);
          console.warn('[voice] worklet back end unavailable:', e && e.message);
          spatialClose(sp);
          return speak(text, { ...opt, backend: 'graph' });
        }
        // A crash loses this line; the next one is on the graph.
        node.onprocessorerror = () => { _wkState.set(c, false); console.error('[voice] worklet stopped'); };
        const lineStats = opt.stats && typeof opt.stats === 'object' ? opt.stats : null;
        node.port.onmessage = (e) => {
          if (e.data?.type === 'error') console.error('[voice] worklet:', e.data.error);
          else if (e.data?.type === 'done') {
            if (lineStats) Object.assign(lineStats, e.data);
            try { node.disconnect(); } catch { /* gone */ }
          }
        };
        node.port.postMessage({ type: 'line', names: WK_TRACK, frames, frame: WK.frame, t0, tracks, k: {
          // a voice can set its own tracheal coupling (`trach`, 0 off): on a low, lax
          // voice the parted pairs read as nasal (tools/voice-fit)
          // F4, F5 and F5's width fitted on David (oq 0.55 era), every voice's default since 2026-12-07; the stock F5 at 4800 ran the top hot
          ...WK, trach: V.trach ?? WK.trach, aper: V.aper ?? WK.aper, f4K: V.f4K ?? 0.92, f5Hz: V.f5Hz ?? 4200, f5Bw: V.f5Bw ?? 300, bwF: V.bwF ?? WK.bwF, b1A: V.b1A ?? WK.b1A, b1B: V.b1B ?? WK.b1B, b2A: V.b2A ?? WK.b2A, b2B: V.b2B ?? WK.b2B, hpcHz: V.hpcHz ?? WK.hpcHz, hpcDb: V.hpcDb ?? WK.hpcDb, lowHz: V.lowHz ?? WK.lowHz, lowDb: V.lowDb ?? WK.lowDb, f0: F0, fshift, oq: Math.max(0.4, Math.min(0.85, V.oq + D.oq * nat)), natural: nat, buzz: buzzAmt, rd0,
          growl: growlAmt, growlRatio: V.growlRatio ?? 0.5, growl2: growlAmt > 0 ? (V.growl2 || 0) : 0, growl2Ratio: V.growl2Ratio ?? 1.5,
          lpA: 1 - Math.exp(-2 * Math.PI * 9000 / c.sampleRate), flatHz: FRIC_FLAT_HZ, flatQ: FRIC_FLAT_Q,
        } }, [tracks.buffer]);
        node.connect(master);
        wkNode = node;
        // cancel() stops a line by calling stop() with no time; the line ends itself.
        src.length = 0;
        src.push(lfo, ...(rmodOsc ? [rmodOsc] : []), { stop: (when) => { if (when !== undefined) return; node.port.postMessage({ type: 'stop' }); try { node.disconnect(); } catch { /* gone */ } } });
        }
      }
      // `mods`: the same patchable sources as a SIREN layer (buildMods), on the voice's own
      // targets (VOICE_MOD_TARGETS). The caller's list wins over the named voice's.
      const vmods = Array.isArray(opt.mods) ? opt.mods : Array.isArray(V.mods) ? V.mods : null;
      if (vmods && vmods.length) {
        const MP = Object.create(null);
        if (wkNode) {
          modTarget(MP, 'pitch', wkNode.parameters.get('detune'), 1);
          modTarget(MP, 'formant', wkNode.parameters.get('formant'), 1);
        } else {
          modTarget(MP, 'pitch', glot.detune, 1);
          for (const f of forms) modTarget(MP, 'formant', f.detune, 1);
        }
        modTarget(MP, 'amp', master.gain, 1);
        const mnodes = [];
        const rel = buildMods(vmods, MP, t0, end + 0.1 - t0, mnodes, null, false, c);
        for (const n of mnodes) n.stop(end + 0.4);
        for (const r of rel) r(end);
        // cancel() calls stop() with no time
        src.push({ stop: (when) => { if (when !== undefined) return; for (const n of mnodes) { try { n.stop(); } catch { /* gone */ } } } });
      }
      if (opt.tap && typeof opt.tap.connect === 'function') (sibOut || master).connect(opt.tap);
      // A layer hands its sources back to the line it rides, which owns the channel, the ducks and the cancel.
      if (LAYER) {
        if (sp) { src.push({ stop: (when) => { if (when === undefined) spatialClose(sp); } }); setTimeout(() => spatialClose(sp), Math.max(0, end + 0.6 - c.currentTime) * 1000); }
        return { src };
      }
      // `layers`: more renders of this same line, starting with it and keeping its timing, each with its own
      // `voice` (over this line's), `gain`, `reverb`, `space` and `mods`: a clear voice over a dark one. Leave a
      // layer's pace alone (speed, stressLen, pause, durs) or it runs ahead of the line.
      if (Array.isArray(opt.layers)) {
        for (const ly of opt.layers.slice(0, 4)) {
          if (!ly) continue;
          const { layers: _l, queue: _q, trace: _t, stats: _s, tap: _p, duck: _d, ...base } = opt;
          const lr = speak(text0, { ...base, ...ly, voice: { ...(opt.voice || {}), ...(ly.voice || {}) }, _layer: { t0, P: P.on ? P.fork() : P } });
          if (lr?.src) src.push(...lr.src);
        }
      }
      // Ducks for the line: TV under Read Aloud, plus `duck` ({ buses, dB } or a list at -9 dB).
      const hold = Math.max(0, end - t0);
      const ducks = [];
      if (ui) ducks.push(readerDuck({ at: t0, hold }));
      // Somebody in the room talking sits the TV under them, so a line is never lost under the set or level with it.
      // Only lines in your room reach the npc channel (a yell or a voice through the wall never does: npc-bubbles.js).
      if (npc) ducks.push(duck(['tv'], NPC_DUCK_DB, { at: t0, hold, attack: 0.08, release: 0.6 }));
      if (opt.duck) {
        const d = Array.isArray(opt.duck) || typeof opt.duck === 'string' ? { buses: opt.duck } : opt.duck;
        ducks.push(duck(d.buses || [], d.dB ?? -9, { at: t0, hold, attack: d.attack ?? 0.05, release: d.release ?? 0.4 }));
      }
      // A placed line gives its panner (and any HRTF slot) back once it's done, or the
      // moment it's cancelled: cancel() calls stop() with no time.
      if (sp) {
        src.push({ stop: (when) => { if (when === undefined) spatialClose(sp); } });
        setTimeout(() => spatialClose(sp), Math.max(0, end + 0.6 - c.currentTime) * 1000);
      }
      chan.lines.push({ src, end: end + 0.1, duck: ducks.length ? { release: () => ducks.forEach(h => h.release()) } : null });
      // The real scheduled length; `delay` is a queued line's wait.
      const res = { duration: end - t0, delay: t0 - c.currentTime + (c.outputLatency || c.baseLatency || 0), channel: chName, backend: SB ? 'sibyl' : wk ? 'worklet' : 'graph', inhales };
      // how much of `delay` is SIBYL's head start: a caller counting from now has to add it
      if (SB) res.lead = Math.max(0, Math.min(_sib.lead + _sib.think, t0 - c.currentTime));
      // a performing line: its register against the voice's (semitones), and whether it began a topic
      if (P.on) res.perf = { key: Math.round(1200 * Math.log2(P.key)) / 100, topic: P.topic, n: P.n };
      if (sp) { res.move = (pos, vel) => spatialMove(sp, pos, vel); res.state = () => spatialState(sp); }
      return res;
    }

    // What kind of main accent a phrase has, by the break it ends on: 'low' under a question's rise, 'fall' at a full
    // stop or the line's end, 'list' in a flat list, 'cont' where more is coming.
    const nucKind = end => (end === '_Q' ? 'low' : !end || isTerm(end) ? 'fall' : TUNING.listFlat > 0 && (end === '_L' || end === '_LA') ? 'list' : 'cont');

    // Voice Lab debug: the phoneme run a line produces. Side-effect free.
    const phonemesFor = (text, opt = {}) => {
      const accent = opt.accent || (opt.voice && opt.voice.accent) || (opt.seed ? voiceFromName(opt.seed).accent : undefined);
      _lex = accent === 'can' ? Object.assign({}, CAN_LEX, opt.lex) : (opt.lex || null); _yod = isBritish(accent);
      if (opt.voice && opt.voice.vs) text = readMatchups(text);
      if (accent === 'can') text = canText(text);
      try {
        _sold = Math.max(-1, Math.min(1, (+opt.excite || 0) * TUNING.excitement)) >= 0.35;
        let ph = applyAssimilation(applyAccent(textToPhonemes(text), accent));
        if (!isBritish(accent)) ph = applyFlap(ph);
        if (_sold) ph = soldNucleus(ph);
        // opt.marks keeps the '+' nucleus marks
        return opt.marks ? ph : ph.filter(p => p !== '+');
      } finally { _lex = null; _yod = false; _sold = false; }
    };
    // TEXT TO PHONEMES, for anyone: the phonemes a line is said with and when each starts, at the pace a voice off
    // `opt.seed` (or the plain one) would say it, as [{ p, at }, ..., { p: 'END', at }], seconds from the line's start:
    // the same shape speak()'s `opt.trace` takes. It sounds nothing, needs no audio context, and gives the same
    // answer for the same text and options on every machine. `opt.accent` as speak() takes it.
    // A vowel carries the same marks the trace gives it: `acc` (1 a stressed word, 2 an emphasised one) and `nuc`,
    // the phrase's main accent, by how its phrase ends (nucKind).
    // (Nothing here knows who's listening: a face that moves its mouth to a line it isn't voicing reads this.)
    const phonemize = (text, opt = {}) => {
      const marked = phonemesFor(String(text || ''), { ...opt, marks: true }), ph = marked.filter(p => p !== '+'), out = [];
      if (!ph.length) return [{ p: 'END', at: 0 }];
      const V = opt.seed ? voiceFromName(opt.seed, opt.sex) : null, D = deliveryFor(0);
      D.durs = (V && V.durs) || ROLL_DURS; D.finalCoda = 1.3; D.finalU = 2;
      const speed = (V && V.speed || 1) * TUNING.rate * (D.rate || 1) * (+opt.speed || 1);
      const end = estimateDuration(ph, speed, undefined, D, out);
      // (an estimate's line starts 80 ms in, as a voiced one starts on its first sound)
      const t0 = out.length ? out[0].at : 0;
      for (const o of out) o.at = Math.max(0, o.at - t0);
      // the marks, laid on the timeline in the order speak() reads them
      let k = 0, nuc = null, acc = 0;
      for (let i = 0; i < marked.length; i++) {
        const code = marked[i];
        if (code === '+') { let j = i + 1; while (j < marked.length && !isBreak(marked[j])) j++; nuc = nucKind(marked[j]); continue; }
        if (code === '*' || code === '!') { acc = code === '!' ? 2 : 1; continue; }
        if (isMark(code) || !PH[code]) continue;
        const o = out[k++];
        if (!o || PH[code].t !== 'V') continue;
        if (nuc) o.nuc = nuc;
        if (acc) o.acc = acc;
        nuc = null; acc = 0;
      }
      out.push({ p: 'END', at: Math.max(0, end - 0.08 - t0) });
      return out;
    };
    return { speak, cancel, loadSibyl, warmSibyl, whenVoiceReady, sibylState: () => _sib && { state: _sib.state, rate: _sib.rate, lead: _sib.lead + _sib.think, late: _sib.late }, 
      setSibylTune: (make) => { _sibTuneMake = make; }, sibylTuned: () => _sib && _sib.tuned,
      setSibylWorker: (make) => { _sib = null; _sibWait.clear(); _sibWaited.clear(); _sibCast.clear(); _sibMake = make; }, pitchCents, left, readerDuck, tuning: TUNING, phonemesFor, phonemize, expandNumbers, g2p, guessStress, phTable: () => PH, estimate: estimateDuration, voiceFor: voiceFromName, phones: () => Object.keys(PH),
      wk: WK, loadWorklet: loadOracleWorklet, setWorkletUrl: (u) => { _wkUrl = u || ''; },
      setFormantNet: (d) => { _formantNet = d || null; }, setFormantUrl: (u) => { _fnUrl = u || ''; }, formantLogs,
      setSourceNet: (d) => { _sourceNet = d || null; }, sourceLogs: (doc, codes, at, acc) => { const xs = headRun(doc, codes, at, acc);
        const o = doc.tracks.map((_, k) => headOut(doc, xs, k).map(v => v * doc.lim[k])); return codes.map((_, i) => o.map(c => c[i])); },
      setConsonantNet: (d) => { _consonantNet = d || null; }, consonantLogs: (doc, codes, at, acc) => { const xs = headRun(doc, codes, at, acc);
        const o = doc.tracks.map((_, k) => headOut(doc, xs, k).map(v => v * doc.lim[k])); return codes.map((_, i) => o.map(c => c[i])); } };
  })();

  global.AudioEngine = {
    init, onUnlock, applyVolumeSettings, setMonoAudio, holdWorld,
    playSfx, lastSfxAt, playSample, clearSampleCache, preloadSamples, sampleEnvelope, sampleReady: (id) => !!fieldBuffer(id), fieldBuffer,
    renderSfx, renderSong, wavBytes, varyConfig,
    MOD_TARGETS,
    VOICE_MOD_TARGETS,
    // the drive/fold curves, for the Rack's displays
    shaperCurve: (kind, amount, type) => (kind === 'fold' ? foldCurve(amount) : driveCurveOf(amount, type)),
    retroReady: () => (ctx ? _retroState.get(ctx) === true : false),
    _setRetroUrl: (url) => { _retroUrl = url || ''; },
    // retro stage for a live synth; `retro.ref` is its full scale
    retroInsert: (c, retro, dest) => retroStage(c, retro || {}, {}, dest),
    loadRetro,
    loopSound, stopLoop, setLoopGain, duckLoop, setEcho, isLooping: (id) => activeLoops.has(id),
    playMusic, stopMusic, stopMusicOwnedBy, pauseMusic, resumeMusic, queueMusic, fadeTo, crossFade, fadeOutMusic, setLayerWeight,
    stop,
    // Sign-out: cut everything at once (music, loops, sfx tails, speech) and shut the context,
    // so nothing plays on into the next login or the next game.
    silence() {
      try { stopMusic(); } catch { /* none */ }
      try { for (const k of [...activeLoops.keys()]) stopLoop(k); } catch { /* none */ }
      if (!ctx) return;
      try { masterGain?.gain.cancelScheduledValues(0); masterGain?.gain.setValueAtTime(0, ctx.currentTime); } catch { /* gone */ }
      try { ctx.close(); } catch { /* already closed */ }
    },
    noteToFreq,
    // Named spaces: plugins/audio owns the world's vocabulary, never this file.
    setSpace,
    setRoom,
    spaceNames: () => Object.keys(SPACES).filter((n) => !n.startsWith('shape:')),
    roomShape, spaceOf: (name) => (SPACES[name] ? { ...SPACES[name] } : null),
    duck,
    setTvBalance,
    // For the test proving Read Aloud's bus has no reverb send.
    _speechBus: () => { ensureContext(); return busFor('ui'); },
    // (`size` is every slot, `shots` and `loops` its two kinds; `load` is what's playing against the budget)
    _voiceStats: () => ({ ...vstat, size: MAX_VOICES, shots: MAX_SHOTS, loops: MAX_LOOPS, live: voices.filter(Boolean).length, priorities: voices.filter(Boolean).map((v) => v.priority),
      asleep: [...activeLoops.values()].filter((e) => !e.live).length, load: { shots: _load.shots, loops: _load.loops, budget: budget(), k: _load.k, badSeconds: _load.badSeconds }, sparks: _sparks }),
    _cueCost: (config, opts) => cueCost(config, opts),
    // for the gate: the governor's look round, and what it goes by
    _tend: () => { _tendAt = -1; _tend(); },
    _loops: () => [...activeLoops.values()].map((e) => ({ id: e.id, live: !!e.live, level: e.level, heard: _loopHeard(e), cost: e.cost })),
    speak: (text, opt) => Speech.speak(text, opt),
    // no channel stops all; 'ui' only Read Aloud
    cancelSpeech: (channel) => Speech.cancel(channel),
    speechLeft: (channel) => Speech.left(channel),
    readerDuck: (opts) => Speech.readerDuck(opts),
    // live TUNING (Voice Lab; tv.js reads lineGapMs)
    voiceTuning: Speech.tuning,
    voiceWk: Speech.wk,         // the worklet back end's constants (WK), for tools and the Voice Lab
    // the voice worklet back end
    loadVoiceWorklet: () => Speech.loadWorklet(),
    // SIBYL: how it stands on this device, and a stand-in worker for the gate
    sibylState: () => Speech.sibylState(),
    whenVoiceReady: (who, ms) => Speech.whenVoiceReady(who, ms),
    warmVoice: () => Speech.warmSibyl(),
    _setSibylWorker: (make) => Speech.setSibylWorker(make),
    _setSibylTune: (make) => Speech.setSibylTune(make), _sibylTuned: () => Speech.sibylTuned(),
    voiceWorkletTuning: Speech.wk,
    _setVoiceWorkletUrl: (url) => Speech.setWorkletUrl(url),
    _phonemesFor: (text, opt) => Speech.phonemesFor(text, opt),
    phonemize: (text, opt) => Speech.phonemize(text, opt),
    _expandNumbers: (t) => Speech.expandNumbers(t),
    _g2p: (w) => Speech.g2p(w),
    _phTable: () => Speech.phTable(),
    _pitchCents: (doc, codes, at, acc) => Speech.pitchCents(doc, codes, at, acc),
    _formantLogs: (doc, codes, at, acc) => Speech.formantLogs(doc, codes, at, acc),
    _setFormantNet: (doc) => Speech.setFormantNet(doc),
    _setSourceNet: (doc) => Speech.setSourceNet(doc),
    _sourceLogs: (doc, codes, at, acc) => Speech.sourceLogs(doc, codes, at, acc),
    _setConsonantNet: (doc) => Speech.setConsonantNet(doc),
    _consonantLogs: (doc, codes, at, acc) => Speech.consonantLogs(doc, codes, at, acc),
    _guessStress: (ph, w) => Speech.guessStress(ph, w),
    // for the gate on voiceFromName's draw ORDER
    _voiceFor: (name, sex) => Speech.voiceFor(name, sex),
    // headless pacing check against broadcast's hold
    _estimateDuration: (phon, speed, shout) => Speech.estimate(phon, speed, shout),
    // an unknown phone is skipped silently on air, so content is checked against this
    _phones: () => Speech.phones(),
    // context, bus (by category, ambient default) and shared noise for a custom synth
    // `{ tv: true }` (or a tv category) routes it through the TV mute
    engineNodes: (category, o) => { const c = ensureContext(); if (!c) return null; category ||= 'ambient'; return { ctx: c, bus: o?.tv || _isTvCat(category) ? _tvGate(category) : cueBus(category, null, !!o?.outside), noise: getNoiseBuffer() }; },
    // how much of the outside gets to you, 0 a shut room .. 1 the street (setOutside)
    setOutside, outsideOpen, outsideShape,
    // the mute on every TV set; a 'tv-mute' window event says when it changes
    setTvMuted, tvMuted: () => _tvMute,
    // the music slot's bass, mids, top and kick, 0..1, for lights that move to it (null with nothing playing)
    musicLevels,
    // a dip on the track playing now (a club between sets), and whether that track has one
    dipMusic, musicDipped,
    // the music slot's beat, from its drum hits: { beat, bpm, conf }, null when it can't be danced to
    musicBeat: () => { musicLevels(); return musicBeat(); },
    // 3D for GLASS seats; playSfx, playSample and loopSound take `position`.
    setListenerPose, moveLoop, loopState,
    setSpatialAudio: (mode) => { _settings.spatialAudio = SPATIAL_MODES.includes(mode) ? mode : 'auto'; },
    spatialModes: () => SPATIAL_MODES.slice(),
    _spatialStats: (frame) => ({ live: _spatial.size, hrtf: _hrtfLive, cap: hrtfCap(), mode: spatialMode(), listener: { ..._frame(frame) } }),
    // read-only views for the audio gates
    _graph: () => {
      ensureContext();
      return {
        master: masterGain, limiter: _limiter, limitTrim: _limitTrim, limit: { ...LIMIT, makeup: LIMIT_MAKEUP },
        buses, tvVoice: tvVoiceGain, tvFx: tvFxGain, reverbSend, reverbNode,
        glue: _glue, glueTrim: _glueTrim, glueSet: { ...GLUE, makeup: GLUE_MAKEUP }, outs: _outs,
        space: _space, zoneSpace: _zoneSpace, roomOverride: _roomOverride,
        sourceRooms: _sourceRooms, sourceRoomCap: SOURCE_ROOM_CAP,
      };
    },
    _noiseBuffer: (colour) => { ensureContext(); return noiseBuffer(colour); },
    _impulse: (name) => { ensureContext(); return impulseFor(name); },
  };

})(typeof window !== 'undefined' ? window : globalThis);
