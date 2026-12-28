// THE OUTSIDE'S LOOPS: the weather, the city and a siren, as the server sends them (audio_ambience, audio_loop_gain,
// audio_stop), kept in step with where you're standing.
//
// ⚠ A BED CAN BE STARTED AFTER ITS LEVEL, AND AFTER IT'S BEEN STOPPED. A loop with a recording waits for the recording,
// and the level that goes with it arrives straight behind it. That level used to be sent to a loop that wasn't there yet
// and lost, so the first time you walked into the city its bed started silent and stayed so till the level next
// changed; and one stopped while its recording was still loading started anyway, for good. Both are remembered here.
//
// ⚠ ONE ZONE CAN BE INDOORS AND OUT. A flat's balcony is the flat, so the server sends a bed two levels: `gain`, what
// gets into the room, and `full`, what it is in the open. standOut(k) is the 3-D view saying which you're in, 0 to 1.
const AE = () => globalThis.AudioEngine;
const levels = new Map();   // id -> { gain, full }
const waiting = new Map();  // id -> the start that's still loading its recordings
let out = 0;

const heard = (l) => (l.full == null ? l.gain : l.gain + (l.full - l.gain) * out);

export function bedStart(def) {
  const A = AE(), id = def?.id || def?.name;
  if (!A?.loopSound || !id) return;
  const ids = (def.config?.layers || []).map((l) => l.sample).filter(Boolean);
  const go = () => {
    A.loopSound(def);
    const l = levels.get(id);
    if (l) A.setLoopGain(id, heard(l), 0.6);
  };
  if (!ids.length || !A.preloadSamples) { go(); return; }
  const token = {};
  waiting.set(id, token);
  A.preloadSamples(ids).then(() => { if (waiting.get(id) === token) { waiting.delete(id); go(); } }).catch(() => {});
}

export function bedLevel(id, gain, full = null, ramp = 0.4) {
  const l = { gain: Number(gain) || 0, full: Number.isFinite(full) ? full : null };
  levels.set(id, l);
  AE()?.setLoopGain?.(id, heard(l), ramp);
}

export function bedStop(scope, id) {
  // (a scope with no id is everything in it)
  if (id) { waiting.delete(id); levels.delete(id); }
  else if (scope !== 'music') { waiting.clear(); levels.clear(); }
  AE()?.stop?.(scope, id);
}

// How far out of doors you're standing, as the view has it: 1 on a balcony, 0 in the room behind it.
export function standOut(k, ramp = 0.35) {
  const v = Math.max(0, Math.min(1, Number(k) || 0));
  if (Math.abs(v - out) < 0.01) return;
  out = v;
  for (const [id, l] of levels) if (l.full != null) AE()?.setLoopGain?.(id, heard(l), ramp);
}

export const _outsideBeds = { levels, waiting, out: () => out };
