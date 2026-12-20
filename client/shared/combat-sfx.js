// A fight's bodies: the CC0 recording of what a blow lands on, under the synth's crack, and the fall at a kill.
//
// A blow is the procedural cue the server already sends (plugins/audio `combatCue`: chop, impact and the rest,
// built here by procedural-sfx.js from parameters and a seed). Its FM and noise layers are short, 0.1 to 0.2 s,
// and they stay as the transient: the crack of contact, tuned by weapon. The server adds `body`, the classes of
// recording to put under it (`punch`, `blunt`, `blade`, `bone`), and withCombatBody() appends a take of each as a
// `sample` layer. The synth plays the moment the cue does; a recording plays once it has loaded on this client
// (audio-engine.js buildSampled), so the first blow of a fight before the preload is the synth alone, as every
// blow was before.
//
// Which take and how it's played come from the cue's seed, so everyone in the room hears the same one. A harder
// blow is louder, brighter and a touch lower; a light one is dull.
//
// THE VOICE. Whoever is hit may grunt or cry out, and whoever dies gives a last cry: `voice: 'kind:mood'` on a blow's
// parameters (combatVoiceCue) or a cue of its own at a kill (deathCryCue). The kind is the victim's (VOICES: a man,
// a woman, a mutant, a beast, a cat, vermin), the mood is grunt, pain or death; the server decides whether there is
// one at all, so the room agrees. A voice is its own cue, not a layer of the blow, because the engine plays a cue's
// recordings only when all of them have loaded, and a voice not yet fetched would hold back the blow's body.
//
// The recordings are client/shared/field-recordings.js `combat_*` and `voice_*` (and the cat's `cat_*`), built by
// scripts/audio/build-field-recordings.mjs.
// see docs/systems-procedural-audio.md#combat

import { FIELD, fieldCall, fieldIds } from './field-recordings.js';

// the recordings each class plays from. A key named twice is picked twice as often.
export const COMBAT_BODY = Object.freeze({
  punch: ['combat_punch', 'combat_punch_b'],
  blunt: ['combat_blunt'],
  blade: ['combat_stab', 'combat_stab', 'combat_slash'],
  bone: ['combat_bone'],
});
// LUFS (momentary max) a take is levelled to at intensity 0 and 1. The synth hits measure -32 to -22, so the body
// sits a few dB over its crack. The blunt recording is quiet for its peak (all transient, -29 to -33), so its range
// is set lower, or every club hit meets MAX_GAIN and a light one is as loud as a heavy one.
const BODY_LUFS = Object.freeze({ punch: [-29, -21], blunt: [-34, -29], blade: [-29, -21], bone: [-31, -23] });
// how far a heavy blow pitches a take down (playback rate at intensity 1 is 1 - this)
const BODY_DROP = Object.freeze({ punch: 0.08, blunt: 0.12, blade: 0.04, bone: 0 });
// The recordings are peak-normalised to 0.89 and a punch is all transient, so levelling one to loudness could ask
// for +12 dB and put it far over full scale. Never more than this: with the synth crack on top, a full take then peaks just under 1.
const MAX_GAIN = 0.85;

const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
// a second, independent draw from the seed (murmur3's finaliser), so the take and the rate don't move together
function mix(s) {
  s = Math.imul(s ^ (s >>> 16), 0x85ebca6b);
  s = Math.imul(s ^ (s >>> 13), 0xc2b2ae35);
  return (s ^ (s >>> 16)) >>> 0;
}

// One class's take as a sample layer, or null for an unknown class or a recording not in the table.
export function combatBodyLayer(cls, seed = 0, intensity = 0.5) {
  const keys = COMBAT_BODY[cls];
  if (!keys) return null;
  const s = mix((seed >>> 0) ^ (cls.length * 0x9e3779b9));
  const key = keys[s % keys.length];
  if (!FIELD[key]) return null;
  const i = clamp01(intensity), [lo, hi] = BODY_LUFS[cls];
  const rate = (1 - BODY_DROP[cls] * i) * (0.94 + (mix(s) % 13) / 100);
  const layer = fieldCall(key, s >>> 4, lo + (hi - lo) * i, {
    rate: +rate.toFixed(3),
    // a light blow is dull; a hard one has all its top
    filter: { type: 'lowpass', freq: Math.round(1800 + 9000 * i * i), q: 0.5 },
  });
  if (!layer) return null;
  layer.gain = Math.min(MAX_GAIN, layer.gain);
  return layer;
}

// The cue procedural-sfx.js built for a blow, with a take under it for each class in `params.body`. Changes `def`
// in place and returns it; a cue with no `body`, or one whose classes aren't known, comes back as it was.
export function withCombatBody(def, params = {}) {
  const body = Array.isArray(params.body) ? params.body : [];
  const layers = def?.config?.layers;
  if (!body.length || !Array.isArray(layers)) return def;
  const takes = body.map((cls) => combatBodyLayer(cls, params.seed, params.intensity)).filter(Boolean);
  // two takes together (an edge finding bone) are each pulled down 2 dB, or the pair peaks over full scale
  for (const l of takes) layers.push(takes.length > 1 ? { ...l, gain: +(l.gain * 0.8).toFixed(3) } : l);
  // a cue is cut at its duration; a take runs to its own length
  const longest = Math.max(0, ...layers.filter((l) => l.sample).map((l) => (l.length || 0) / (l.rate || 1)));
  def.config.duration = Math.max(def.config.duration || 0, longest);
  return def;
}

// A thud from low noise and a dropping sine, the stand-in for the fall until the recording loads
const FALL_SYNTH = [
  { noiseMix: 1, filter: { type: 'lowpass', freq: 220, q: 0.7 }, adsr: { a: 0.004, d: 0.22, s: 0, r: 0.1 }, gain: 0.7 },
  { waveform: 'sine', freq: 70, pitchBend: { to: 45, time: 0.15 }, adsr: { a: 0.002, d: 0.18, s: 0, r: 0.08 }, gain: 0.5 },
];
const FALL_DELAY = 0.35;   // the killing blow lands, then the body

// A body hitting the floor, after the killing blow. `intensity` 0..1: how hard it went down.
export function fallCue(seed = 0, intensity = 0.6) {
  const s = mix(seed >>> 0), i = clamp01(intensity);
  const rec = fieldCall('combat_fall', s, -24 + 6 * i, { rate: +(0.92 + (s % 11) / 100).toFixed(3), delay: FALL_DELAY });
  if (rec) rec.gain = Math.min(MAX_GAIN, rec.gain);
  return {
    id: 'sfx_combat_fall', name: 'sfx_combat_fall', category: 'combat', priority: 6,
    config: { duration: FALL_DELAY + 1.3, layers: [...FALL_SYNTH.map((l) => ({ ...l, delay: FALL_DELAY, alt: true })), ...(rec ? [rec] : [])] },
  };
}

// Every combat recording's sample id, for AudioEngine.preloadSamples when a fight starts.
export const combatSampleIds = () => fieldIds([...new Set([...Object.values(COMBAT_BODY).flat(), 'combat_fall'])]);

// ── voices ────────────────────────────────────────────────────────────────────────────────────────────────────────

// The recordings each voice plays by mood. A mood a voice lacks falls back: grunt to pain, pain to grunt.
export const VOICES = Object.freeze({
  man: { grunt: ['voice_man_grunt'], pain: ['voice_man_pain'], death: ['voice_man_death'] },
  woman: { pain: ['voice_woman_pain'], death: ['voice_woman_death'] },
  mutant: { pain: ['voice_mutant_pain', 'voice_mutant_groan'], death: ['voice_mutant_death', 'voice_mutant_scream'] },
  beast: { pain: ['voice_beast_yelp'], death: ['voice_beast_cry'] },
  cat: { pain: ['cat_hiss', 'cat_hiss_b', 'cat_growl_hiss'], death: ['cat_yowl', 'cat_yowl_b'] },
  vermin: { pain: ['voice_vermin_squeak'], death: ['voice_vermin_shriek'] },
});
export const VOICE_MOODS = Object.freeze(['grunt', 'pain', 'death']);
// the rare one: the server sends mood `wilhelm` instead of `death`, about one kill in WILHELM_ODDS, for a man
export const WILHELM_ODDS = 250;
// LUFS (momentary max) by mood, at intensity 0 and 1; a death cry has no intensity
const VOICE_LUFS = Object.freeze({ grunt: [-27, -23], pain: [-25, -20], death: [-20, -20], wilhelm: [-19, -19] });
// a voice is less spiky than a punch, but a scream normalised to its peak still mustn't be pushed past it
const VOICE_MAX_GAIN = 1;
const VOICE_DELAY = 0.04;   // the blow, then the voice

function voiceKeys(kind, mood) {
  if (mood === 'wilhelm') return FIELD.voice_wilhelm ? ['voice_wilhelm'] : voiceKeys(kind, 'death');
  const v = VOICES[kind];
  if (!v) return null;
  return v[mood] || (mood === 'grunt' ? v.pain : mood === 'pain' ? v.grunt : null) || null;
}

// One voice as a sample layer, or null for an unknown kind or mood.
export function voiceLayer(kind, mood, seed = 0, intensity = 0.5) {
  const keys = voiceKeys(kind, mood);
  if (!keys?.length) return null;
  const s = mix((seed >>> 0) ^ 0x5bd1e995);
  const key = keys[s % keys.length];
  if (!FIELD[key]) return null;
  const [lo, hi] = VOICE_LUFS[mood] || VOICE_LUFS.pain, i = clamp01(intensity);
  // a person's pitch moves less than a beast's before it stops sounding like them
  const spread = kind === 'man' || kind === 'woman' || mood === 'wilhelm' ? 5 : 11;
  const rate = 1 - spread / 200 + (mix(s) % (spread + 1)) / 100;
  const layer = fieldCall(key, s >>> 5, lo + (hi - lo) * i, { rate: +rate.toFixed(3), delay: VOICE_DELAY });
  if (!layer) return null;
  layer.gain = Math.min(VOICE_MAX_GAIN, layer.gain);
  return layer;
}

const voiceDef = (layer, priority) => ({
  id: 'sfx_combat_voice', name: 'sfx_combat_voice', category: 'combat', priority,
  config: { duration: VOICE_DELAY + (layer.length || 0) / (layer.rate || 1), layers: [layer] },
});

// The voice on a blow's parameters (`voice: 'man:pain'`) as a cue of its own, or null when there's none.
export function combatVoiceCue(params = {}) {
  const [kind, mood] = String(params.voice || '').split(':');
  const layer = kind && mood ? voiceLayer(kind, mood, params.seed, params.intensity) : null;
  return layer ? voiceDef(layer, 5) : null;
}

// A last cry at a kill, or null for a voice that has none. `mood` is 'death' or, rarely, 'wilhelm'.
export function deathCryCue(kind, seed = 0, mood = 'death') {
  const layer = voiceLayer(kind, mood, seed, 1);
  return layer ? voiceDef(layer, 6) : null;
}

// Every recording a voice can play, for AudioEngine.preloadSamples.
export const voiceSampleIds = (kind) => {
  const v = VOICES[kind];
  return v ? fieldIds([...new Set(Object.values(v).flat())]) : [];
};
