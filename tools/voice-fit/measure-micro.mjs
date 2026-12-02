// measure-micro.mjs: where the pitch moves round a syllable's start, speaker against voice.
//
//   node tools/voice-fit/measure-micro.mjs <speaker.wav> <align.json> <voice.json> <segs.json>
//   (env T=name=v,... sets TUNING for the render; VO=name=v,... the voice)
//
// Two things a listener hears as a person's pitch and not a machine's. Microprosody: a vowel
// after a voiceless consonant starts higher than its target and falls to it in about 50 ms,
// less so after a voiced one (Lehiste and Peterson 1961, Hombert 1978). And where the
// syllable's move happens: on its onset consonant, so the vowel starts on its target (Xu's
// target approximation), or inside the vowel. For each vowel of 80 ms or more this reads F0
// (measure-flow.mjs's tracker) at its first tracked frame in the first 30 ms and 50 ms in,
// against its middle, in semitones, by the sound before it; and after a sonorant, F0 at the
// sonorant's middle against the vowel's. Medians, with the count.
import { readFileSync } from 'node:fs';
import { setup } from './synth.mjs';
import { readWav } from './measure-bands.mjs';
import { to16k } from './glottal.mjs';
import { track } from './measure-flow.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..') + '/';
const [, , WAV, ALIGN, VOICE, SEGS] = process.argv;
const VOW = new Set(['IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OW', 'OY', 'AW']);
const VL = new Set(['P', 'T', 'K', 'F', 'S', 'SH', 'TH', 'CH', 'HH']), VD = new Set(['B', 'D', 'G', 'V', 'Z', 'DH', 'JH', 'ZH']), SON = new Set(['M', 'N', 'NG', 'L', 'R', 'W', 'Y']);
const cls = p => VL.has(p) ? 'voiceless' : VD.has(p) ? 'voiced obs' : SON.has(p) ? 'sonorant' : null;
function tally(fr, ph, t0, out) {
  const at = t => { const f = fr[Math.round((t - t0) * 100)]; return f && f.st != null ? f.st : NaN; };
  for (let i = 1; i < ph.length; i++) {
    const v = ph[i], c = ph[i - 1]; if (!VOW.has(v.p) || v.end - v.start < 0.08) continue;
    const k = cls(c.p); if (!k) continue;
    const mid = at((v.start + v.end) / 2); if (!Number.isFinite(mid)) continue;
    let s = NaN; for (let t = v.start; t < v.start + 0.03; t += 0.01) { s = at(t); if (Number.isFinite(s)) break; }
    const o = out[k] ??= { s: [], m50: [], cm: [] };
    o.s.push(s - mid); o.m50.push(at(v.start + 0.05) - mid);
    if (SON.has(c.p) && c.end - c.start > 0.04) o.cm.push(at((c.start + c.end) / 2) - mid);
  }
}
const med = a => { const s = a.filter(Number.isFinite).sort((x, y) => x - y); return s.length ? s[s.length >> 1] : NaN; };
const sp = {}, vo = {};
const rec = readWav(WAV);
const segs = JSON.parse(readFileSync(SEGS, 'utf8'));
const align = JSON.parse(readFileSync(ALIGN, 'utf8'));
for (const s of segs) { const l = align[s.id]; if (!l) continue; tally(track(to16k(rec.x.subarray(Math.round(s.t0 * rec.sr), Math.round(s.t1 * rec.sr)), rec.sr)), l.phones, s.t0, sp); }
const voice = JSON.parse(readFileSync(VOICE, 'utf8')).voice;
for (const kv of (process.env.VO || '').split(',').filter(Boolean)) { const [a, b] = kv.split('='); voice[a] = +b; }
const { render, SR, A } = await setup();
for (const kv of (process.env.T || '').split(',').filter(Boolean)) { const [a, b] = kv.split('='); A.voiceTuning[a] = +b; }
for (const [f, n] of [['formant', '_setFormantNet'], ['source', '_setSourceNet'], ['consonant', '_setConsonantNet']]) A[n](JSON.parse(readFileSync(ROOT + `client/shared/oracle-${f}.json`, 'utf8')));
for (const s of segs) { const tr = []; const x = render(s.text, voice, tr); tally(track(to16k(x, SR)), tr.slice(0, -1).map((t, i) => ({ p: t.p, start: t.at, end: tr[i + 1].at })), 0, vo); }
console.log('before vowel   n sp/vo    start   +50ms   (st re vowel middle; speaker / voice)   consonant middle');
for (const k of ['voiceless', 'voiced obs', 'sonorant']) {
  const a = sp[k], b = vo[k];
  console.log(k.padEnd(11), String(a.s.length).padStart(4) + '/' + String(b.s.length).padEnd(4), `${med(a.s).toFixed(2)}/${med(b.s).toFixed(2)}`.padStart(12), `${med(a.m50).toFixed(2)}/${med(b.m50).toFixed(2)}`.padStart(12), k === 'sonorant' ? `${med(a.cm).toFixed(2)}/${med(b.cm).toFixed(2)}`.padStart(14) : '');
}
