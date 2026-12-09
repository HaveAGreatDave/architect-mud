"""consonant-habits.py: how speakers say T, H, L, R and -ing, from MFA TextGrids.

  <venv python> tools/voice-fit/ddsp/consonant-habits.py <out.json> name=<tg dir>|<wav dir>|<wav pattern>|spk1,spk2 ...

  <wav pattern> is a format string over {spk} and {stem}, e.g. '{spk}/{stem}_mic1.flac' for VCTK or
  '{stem}.flac' for a single-speaker corpus (then give '.' as the speaker list and no spk folder).

Every measure is within the speaker, so men, women and microphones compare:
  T      for each T not at a word's start: the 3-8 kHz level of the T interval's loudest 10 ms over
         the median of the speaker's /s/ (a released t has a burst near a sibilant's level; a glottal
         stop has none), and its voiced share. Split by context: between vowels in a word ('water'),
         word-final before a vowel ('get out'), word-final before a pause or consonant ('flat sound').
  H      word-initial HH before a stressed vowel: voiced share and the 1-8 kHz noise over the
         following vowel's (a kept /h/ is noisy and unvoiced; a dropped one is the vowel).
  L      F2 at the middle of L, at a syllable's start (before a vowel) and end (after one): the coda
         minus onset gap says how dark the coda L is, and the onset's F2 alone how clear the onset is.
  R      F3 at the middle of a prevocalic R over the speaker's median vowel F3.
  NG     a word-final -ing (IH NG) before a vowel: is there a burst after the nasal (velar 'ng-g')?
"""
import json, re, sys
from pathlib import Path
from multiprocessing import Pool
import numpy as np
import soundfile as sf
import parselmouth
from parselmouth.praat import call
from scipy.signal import butter, sosfiltfilt

VOW = {'IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'EY', 'AY', 'OY', 'OW', 'AW'}


def tiers(p):
    t = Path(p).read_text(encoding='utf-8')
    out = {}
    for name in ('words', 'phones'):
        seg = t[t.index(f'name = "{name}"'):]
        if name == 'words' and 'name = "phones"' in seg:
            seg = seg[:seg.index('name = "phones"')]
        out[name] = [(m.group(3), float(m.group(1)), float(m.group(2)))
                     for m in re.finditer(r'xmin = ([\d.]+)\s+xmax = ([\d.]+)\s+text = "([^"]*)"', seg)]
    return out


def band_db(x, sr, lo, hi):
    sos = butter(4, [lo, min(hi, sr / 2 - 100)], 'bandpass', fs=sr, output='sos')
    y = sosfiltfilt(sos, x)
    hop = int(0.005 * sr); win = int(0.01 * sr)
    e = np.array([np.mean(y[i:i + win] ** 2) for i in range(0, len(y) - win, hop)]) + 1e-12
    return 10 * np.log10(e), hop


def speaker(job):
    name, tgdir, wavdir, pat, spk = job
    tgd = Path(tgdir) / spk if spk != '.' else Path(tgdir)
    M = {k: [] for k in ('t_vv', 't_fv', 't_fp', 't_vv_voiced', 'h_noise', 'h_voiced', 'l_on', 'l_coda', 'r_f3', 'ng_burst', 's_ref', 'v_f3')}
    for tg in sorted(tgd.glob('*.TextGrid')):
        wav = Path(wavdir) / pat.format(spk=spk, stem=tg.stem)
        if not wav.exists():
            continue
        T = tiers(tg)
        x, sr = sf.read(wav)
        x = x.mean(1) if x.ndim > 1 else x
        hf, hop = band_db(x, sr, 3000, 8000)
        nz, _ = band_db(x, sr, 1000, 8000)
        snd = parselmouth.Sound(x, sr)
        pit = snd.to_pitch_ac(0.005, 60, 450)
        fm = snd.to_formant_burg(0.005, 5, 5250, 0.025, 50)
        fr = lambda t: int(t / (hop / sr))
        seg = lambda arr, a, b: arr[max(0, fr(a)):max(fr(a) + 1, fr(b))]
        def voiced(a, b):
            ts = np.arange(a, b, 0.005)
            return float(np.mean([call(pit, 'Get value at time', t, 'Hertz', 'linear') == call(pit, 'Get value at time', t, 'Hertz', 'linear') for t in ts])) if len(ts) else 0.0
        F = lambda n, t: call(fm, 'Get value at time', n, t, 'hertz', 'linear')
        P = [p for p in T['phones'] if p[0]]
        wstart = {round(a, 3) for w, a, b in T['words'] if w}
        wend = {round(b, 3) for w, a, b in T['words'] if w}
        lab = lambda i: P[i][0].rstrip('012') if 0 <= i < len(P) else ''
        for i, (l, a, b) in enumerate(P):
            L = l.rstrip('012')
            mid = (a + b) / 2
            if L == 'S' and b - a > 0.05:
                s = seg(hf, a, b)
                if len(s): M['s_ref'].append(float(np.median(s)))
            if L in VOW and b - a > 0.05:
                f3 = F(3, mid)
                if f3 == f3: M['v_f3'].append(f3)
            if L == 'T' and round(a, 3) not in wstart:
                s = seg(hf, a, b + 0.02)
                if not len(s): continue
                pk = float(s.max())
                gap_after = i + 1 >= len(P) or P[i + 1][1] - b > 0.03
                nxt, prv = lab(i + 1), lab(i - 1)
                final = round(b, 3) in wend
                if not final and prv in VOW and nxt in VOW:
                    M['t_vv'].append(pk); M['t_vv_voiced'].append(voiced(a, b))
                elif final and nxt in VOW and not gap_after:
                    M['t_fv'].append(pk)
                elif final:
                    M['t_fp'].append(pk)
            if L == 'HH' and round(a, 3) in wstart and i + 1 < len(P) and P[i + 1][0].endswith('1'):
                va, vb = P[i + 1][1], P[i + 1][2]
                h, v = seg(nz, a, b), seg(nz, va + (vb - va) * 0.3, va + (vb - va) * 0.7)
                if len(h) and len(v):
                    M['h_noise'].append(float(np.median(h) - np.median(v)))
                    M['h_voiced'].append(voiced(a, b))
            if L == 'L' and b - a > 0.04:
                f2 = F(2, mid)
                if f2 != f2: continue
                if lab(i + 1) in VOW: M['l_on'].append(f2)
                elif lab(i - 1) in VOW: M['l_coda'].append(f2)
            if L == 'R' and lab(i + 1) in VOW and b - a > 0.03:
                f3 = F(3, mid)
                if f3 == f3: M['r_f3'].append(f3)
            if L == 'NG' and lab(i - 1) == 'IH' and round(b, 3) in wend and lab(i + 1) in VOW and i + 1 < len(P) and P[i + 1][1] - b < 0.03:
                s = seg(hf, b - 0.01, b + 0.03); n = seg(hf, a, b)
                if len(s) and len(n): M['ng_burst'].append(float(s.max() - np.median(n)))
    return name, spk, M


def summary(M):
    med = lambda a: float(np.median(a)) if len(a) else None
    s = med(M['s_ref']); v3 = med(M['v_f3'])
    rel = lambda a: [round(x - s, 1) for x in a] if s is not None else []
    t_rel = {k: rel(M[k]) for k in ('t_vv', 't_fv', 't_fp')}
    # a T with no burst within 25 dB of the speaker's /s/ counts as unreleased (glottal or dropped)
    unrel = {k: (round(float(np.mean(np.array(v) < -25)), 2) if v else None) for k, v in t_rel.items()}
    return {
        'T_burst_vs_s_dB': {k: med(v) for k, v in t_rel.items()},
        'T_unreleased_share': unrel,
        'T_n': {k: len(v) for k, v in t_rel.items()},
        'T_vv_voiced': med(M['t_vv_voiced']),
        'H_noise_over_vowel_dB': med(M['h_noise']), 'H_voiced': med(M['h_voiced']), 'H_n': len(M['h_noise']),
        'H_dropped_share': round(float(np.mean(np.array(M['h_voiced']) > 0.8)), 2) if M['h_voiced'] else None,
        'L_onset_F2': med(M['l_on']), 'L_coda_F2': med(M['l_coda']),
        'L_coda_minus_onset': (med(M['l_coda']) - med(M['l_on'])) if M['l_on'] and M['l_coda'] else None,
        'R_F3_over_vowel_F3': round(med(M['r_f3']) / v3, 3) if M['r_f3'] and v3 else None,
        'NG_burst_dB': med(M['ng_burst']), 'NG_n': len(M['ng_burst']),
    }


def main():
    out = Path(sys.argv[1]); jobs = []
    for g in sys.argv[2:]:
        name, rest = g.split('=', 1)
        tgdir, wavdir, pat, spks = rest.split('|')
        jobs += [(name, tgdir, wavdir, pat, s) for s in spks.split(',')]
    with Pool(8) as pool:
        res = pool.map(speaker, jobs)
    groups = {}
    for name, spk, M in res:
        groups.setdefault(name, {})[spk] = summary(M)
    result = {}
    for name, per in groups.items():
        keys = next(iter(per.values())).keys()
        agg = {}
        for k in keys:
            vals = [p[k] for p in per.values()]
            if isinstance(vals[0], dict):
                agg[k] = {kk: (round(float(np.median([v[kk] for v in vals if v[kk] is not None])), 2)
                               if any(v[kk] is not None for v in vals) else None) for kk in vals[0]}
            else:
                xs = [v for v in vals if v is not None]
                agg[k] = round(float(np.median(xs)), 3) if xs else None
        result[name] = {'median': agg, 'speakers': per}
        print(name, json.dumps(agg))
    json.dump(result, open(out, 'w'), indent=1)


if __name__ == '__main__':
    main()
