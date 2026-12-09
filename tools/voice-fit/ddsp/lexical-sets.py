"""lexical-sets.py: VCTK speakers' stressed vowels by Wells lexical set, not by ARPAbet label.

  <venv python> tools/voice-fit/ddsp/lexical-sets.py <vctk dir> <out.json> name=M:p1,p2 name=F:p3,p4 ...

ARPAbet files BATH under TRAP's AE, STRUT and lettER apart from their accents' merges, and START
under LOT's AA, so a group's medians by label can't show which sets an accent merges. This reads
each MFA TextGrid's words and phones tiers, sorts every word's stressed vowel into its set by phone,
next phone and spelling, and measures it with Praat (F1 to F3 at 20, 50 and 80%, and its length).

Per group: each speaker's medians, then the median over speakers, in Hz (one sex per group) and in
Lobanov z-scores against the speaker's own vowels (comparable across sexes). Also, for words the
dictionary gives two ways (bath AE1 or AA1), which one MFA picked, per set.
"""
import json, re, sys
from pathlib import Path
from multiprocessing import Pool
import numpy as np
import soundfile as sf
import parselmouth
from parselmouth.praat import call

BATH = set('''after afternoon afterwards ask asked asking answer answered banana basket bath baths branch
cant can't castle chance class classes classroom craft dance danced dancing demand draft example fast
faster glass glasses graph grass half laugh laughed laughing last lasted master nasty pass passed passing
past path paths plant plants rather staff task advance advantage aunt france grant command branches
disaster plaster vast mask cast contrast'''.split())
PALM = set('father calm palm spa bra ma pa papa mama drama lager llama'.split())
CLOTH_NEXT = {'F', 'TH', 'S', 'G', 'NG'}
VOWS = {'IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'EY', 'AY', 'OY', 'OW', 'AW'}


def tiers(p):
    t = Path(p).read_text(encoding='utf-8')
    out = {}
    for name in ('words', 'phones'):
        seg = t[t.index(f'name = "{name}"'):]
        if name == 'words':
            seg = seg[:seg.index('name = "phones"')] if 'name = "phones"' in seg else seg
        out[name] = [(m.group(3), float(m.group(1)), float(m.group(2)))
                     for m in re.finditer(r'xmin = ([\d.]+)\s+xmax = ([\d.]+)\s+text = "([^"]*)"', seg)]
    return out


def lexset(word, ph, k):
    """The set of the vowel at ph[k] (label with stress digit) in word."""
    lab = ph[k][:-1]; st = ph[k][-1]
    nx = ph[k + 1] if k + 1 < len(ph) else ''
    r = nx == 'R'
    if st == '0':
        if lab == 'ER': return 'lettER'
        if lab == 'AH': return 'commA'
        if lab == 'IY' and k == len(ph) - 1: return 'happY'
        return None
    if st != '1': return None
    if word in BATH and lab in ('AE', 'AA'): return 'BATH'
    if word in PALM and lab == 'AA': return 'PALM'
    if lab == 'IY': return 'NEAR' if r else 'FLEECE'
    if lab == 'IH': return 'NEAR' if r else 'KIT'
    if lab == 'EH': return 'SQUARE' if r else 'DRESS'
    if lab == 'AE': return None if r else 'TRAP'
    if lab == 'AA': return 'START' if r else 'LOT'
    if lab == 'AO':
        if r: return 'NORTH'
        return 'CLOTH' if nx in CLOTH_NEXT else 'THOUGHT'
    if lab in ('UH', 'UW'):
        if r: return 'CURE'
        return 'FOOT' if lab == 'UH' else 'GOOSE'
    if lab == 'AH': return 'STRUT'
    if lab == 'ER': return 'NURSE'
    return {'EY': 'FACE', 'AY': 'PRICE', 'OY': 'CHOICE', 'OW': 'GOAT', 'AW': 'MOUTH'}.get(lab)


CFG = {}


def speaker(job):
    spk, sex = job
    vdir = CFG['vctk']; ceil = 5000 if sex == 'M' else 5500
    got, picks = {}, {}
    for tg in sorted((vdir / 'mfa' / 'aligned' / spk).glob('*.TextGrid')):
        wav = vdir / 'wav48_silence_trimmed' / spk / f'{tg.stem}_mic1.flac'
        if not wav.exists():
            continue
        T = tiers(tg)
        x, sr = sf.read(wav)
        s = parselmouth.Sound(x.mean(1) if x.ndim > 1 else x, sr)
        fm = None
        for w, a, b in T['words']:
            if not w:
                continue
            ph = [(l, pa, pb) for l, pa, pb in T['phones'] if l and pa >= a - 1e-6 and pb <= b + 1e-6]
            labs = [l for l, _, _ in ph]
            for k, (l, pa, pb) in enumerate(ph):
                if l[:-1] not in VOWS or not l[-1].isdigit():
                    continue
                st = lexset(w, labs, k)
                if not st or pb - pa < 0.04:
                    continue
                if st in ('BATH', 'TRAP', 'LOT', 'PALM', 'START'):
                    picks.setdefault(st, {}).setdefault(l[:-1], 0)
                    picks[st][l[:-1]] += 1
                if fm is None:
                    fm = s.to_formant_burg(0.005, 5, ceil, 0.025, 50)
                row = [[call(fm, 'Get value at time', n, pa + u * (pb - pa), 'hertz', 'linear') for n in (1, 2, 3)]
                       for u in (0.2, 0.5, 0.8)]
                row = np.array(row)
                if np.isfinite(row).all():
                    got.setdefault(st, []).append((row, pb - pa))
    if not got:
        return spk, sex, {}, {}, picks
    # Lobanov: z-score F1 and F2 against every vowel this speaker said (mid-points)
    allmid = np.array([r[1] for v in got.values() for r, _ in v])
    mu, sd = allmid.mean(0), allmid.std(0)
    hz, z = {}, {}
    for st, v in got.items():
        if len(v) < 3:
            continue
        rows = np.array([r for r, _ in v]); durs = [d for _, d in v]
        m = np.median(rows, 0)
        hz[st] = {'f': m.round().tolist(), 'dur': round(float(np.median(durs)), 3), 'n': len(v)}
        z[st] = ((m[1] - mu) / sd).round(3).tolist()
    return spk, sex, hz, z, picks


def init(c):
    CFG.update(c)


def main():
    vdir, out = Path(sys.argv[1]), Path(sys.argv[2])
    groups = {}
    for g in sys.argv[3:]:
        name, rest = g.split('=')
        sex, spks = rest.split(':')
        groups[name] = (sex, spks.split(','))
    jobs = [(s, sex) for sex, spks in groups.values() for s in spks]
    with Pool(8, initializer=init, initargs=({'vctk': vdir},)) as pool:
        res = {r[0]: r for r in pool.map(speaker, jobs)}
    result = {}
    for name, (sex, spks) in groups.items():
        rs = [res[s] for s in spks if s in res and res[s][2]]
        sets = sorted({st for r in rs for st in r[2]})
        G = {}
        for st in sets:
            have = [r for r in rs if st in r[2]]
            G[st] = {
                'f': np.median([r[2][st]['f'] for r in have], 0).round().astype(int).tolist(),
                'z': np.median([r[3][st] for r in have], 0).round(2).tolist(),
                'dur': round(float(np.median([r[2][st]['dur'] for r in have])), 3),
                'speakers': len(have), 'n': int(sum(r[2][st]['n'] for r in have)),
            }
        picks = {}
        for r in rs:
            for st, c in r[4].items():
                for lab, n in c.items():
                    picks.setdefault(st, {}).setdefault(lab, 0); picks[st][lab] += n
        result[name] = {'sex': sex, 'speakers': [r[0] for r in rs], 'sets': G, 'mfa_picks': picks}
        print(f'{name}: {len(rs)} speakers, {len(G)} sets')
    json.dump(result, open(out, 'w'), indent=1)


if __name__ == '__main__':
    main()
