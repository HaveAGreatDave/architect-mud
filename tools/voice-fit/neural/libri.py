"""libri.py: LibriTTS (SLR60, CC BY 4.0) made ready for vctk-dict.mjs, MFA and prep.py.

  <venv python> -I tools/voice-fit/neural/libri.py pick <LibriTTS/train-clean-100> <libri dir> [--hours 22] [--each 20]
  <venv python> -I tools/voice-fit/neural/libri.py accents <libri dir>

pick      measures every speaker's recordings and takes the cleanest until there are --hours, at most --each
          minutes from one, men and women in turn. People read for LibriVox on their own microphones, and
          an MP3 with a hiss or no top end would teach SIBYL to hiss. Writes <libri dir>/picked.json:
          { speakers: { l19: { sex, accent, snr, top, f0 } }, lines: [{ name, spk, wav, text }] }
accents   after aligning: how often MFA chose each speaker's RP pronunciation over the GA one, where ORACLE
          has two. Over RP_FROM the speaker is planned in RP, between the two they're dropped as neither.

A speaker is 'l' and their LibriTTS number, so none is taken for one of VCTK's 'p' speakers.
"""
import os
for v in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[v] = '1'
import json, re, sys, wave
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'ddsp'))
SR = 24000
MIN_S, MAX_S = 1.2, 14          # a line's length; past 14 s one slip loses a lot
QUIET, TOP = 33, -35            # dB: a noisier speaker, or one whose recording stops short of 8 kHz, is never taken
GA_TO, RP_FROM = 0.24, 0.36    # share of RP choices: VCTK's 29 North Americans are 0.04 to 0.32 (27 under 0.25), its English 0.21 to 0.53


def seconds(p):
    return (os.path.getsize(p) - 44) / 2 / SR


def read(p):
    with wave.open(str(p)) as w:
        assert w.getframerate() == SR and w.getnchannels() == 1 and w.getsampwidth() == 2, p
        return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768


def readable(t):
    """A sentence, not a heading in capitals or a line of initials and figures."""
    w = re.findall(r"[A-Za-z']+", t)
    return len(w) >= 3 and sum(x.isupper() and len(x) > 1 for x in w) <= 1 and sum(len(x) == 1 and x.lower() not in 'aio' for x in w) == 0 \
        and not re.search(r'[0-9\[\]{}<>_*]', t) and t.isascii()


def measure(job):
    """(speaker, lines, snr dB, top dB, median pitch). top: 8 to 11 kHz against 2 to 4 kHz in the loud frames."""
    spk, d = job
    from data import pitch
    lines = []
    for w in sorted(Path(d).glob('*/*.wav')):
        t = w.with_suffix('.normalized.txt')
        if t.exists() and MIN_S <= seconds(w) <= MAX_S:
            s = t.read_text(encoding='utf-8').strip()
            if readable(s):
                lines.append((str(w), s, seconds(w)))
    if len(lines) < 20:
        return spk, [], 0, 0, 0
    snr, top, f0 = [], [], []
    for w, _, s in [l for l in lines if l[2] > 3][::max(1, len(lines) // 10)][:10]:
        x = read(w); n = len(x) // 480
        X = x[:n * 480].reshape(n, 480)
        e = 10 * np.log10((X ** 2).mean(1) + 1e-10)
        snr.append(np.percentile(e, 90) - np.percentile(e, 5))
        P = np.abs(np.fft.rfft(X[e > np.percentile(e, 60)] * np.hanning(480), axis=1)) ** 2      # 50 Hz bins
        top.append(10 * np.log10(P[:, 160:220].mean() / P[:, 40:80].mean()))
        p = pitch(x[:SR * 4].astype(np.float64), SR, 0.01, int(min(4, s) * 100), 60, 400)
        if (p > 0).any():
            f0.append(np.median(p[p > 0]))
    return spk, lines, float(np.median(snr)), float(np.median(top)), float(np.median(f0)) if f0 else 0


def pick(root, out, hours, each):
    jobs = [('l' + d.name, str(d)) for d in sorted(Path(root).iterdir()) if d.is_dir()]
    with ProcessPoolExecutor(5) as ex:
        R = [r for r in ex.map(measure, jobs) if r[1] and r[4] and r[2] >= QUIET and r[3] >= TOP]
    # quiet between words, then a top end; past 45 dB and -15 dB more is no better
    score = lambda r: min(r[2], 45) + 0.7 * min(r[3], -15)
    sexes = {s: sorted((r for r in R if (r[4] > 155) == (s == 'F')), key=score, reverse=True) for s in 'MF'}
    out.mkdir(parents=True, exist_ok=True)
    S, L, total = {}, [], {'M': 0, 'F': 0}
    while sum(total.values()) < hours * 3600 and any(sexes.values()):
        s = min((x for x in 'MF' if sexes[x]), key=lambda x: total[x])
        spk, lines, snr, top, f0 = sexes[s].pop(0)
        S[spk] = {'sex': s, 'accent': None, 'snr': round(snr, 1), 'top': round(top, 1), 'f0': round(f0)}
        t = 0
        for i, (w, text, sec) in enumerate(lines, 1):
            if t > each * 60:
                break
            L.append({'name': f'{spk}_{i:04d}', 'spk': spk, 'wav': w, 'text': text}); t += sec
        total[s] += t
    (out / 'picked.json').write_text(json.dumps({'speakers': S, 'lines': L}), encoding='utf-8')
    q = lambda k: '%.0f to %.0f' % (min(v[k] for v in S.values()), max(v[k] for v in S.values()))
    print(f"{len(jobs)} speakers measured, {len(S)} taken ({sum(v['sex'] == 'M' for v in S.values())} men), {len(L)} lines, "
          f"{total['M'] / 3600:.1f} h of men and {total['F'] / 3600:.1f} h of women; quiet {q('snr')} dB, top {q('top')} dB")


def rp_share(d, names, prons):
    """Of the words ORACLE says two ways, the share MFA heard the RP way."""
    n = [0, 0]
    for p in names:
        if not p.exists():
            continue
        t = p.read_text(encoding='utf-8'); cut = t.index('name = "phones"')
        iv = lambda s: [(m[3], float(m[1]), float(m[2])) for m in re.finditer(r'xmin = ([\d.]+)\s+xmax = ([\d.]+)\s+text = "([^"]*)"', s)]
        ph = iv(t[cut:])
        for w, a, b in iv(t[t.index('name = "words"'):cut]):
            v = prons.get(w)
            if not v or len(v) < 2:
                continue
            said = ' '.join(l for l, s, e in ph if s >= a - 1e-4 and e <= b + 1e-4)
            for x in v:
                if x['mfa'] == said:
                    n[x['accent'] == 'rp'] += 1
    return n[1] / max(1, sum(n)), sum(n)


def accents(d):
    P = json.loads((d / 'picked.json').read_text(encoding='utf-8')); prons = json.load(open(d / 'mfa/oracle-pron.json'))
    by = {}
    for l in P['lines']:
        by.setdefault(l['spk'], []).append(d / 'mfa/aligned' / l['spk'] / f"{l['name']}.TextGrid")
    tally = {'ga': 0, 'rp': 0, 'neither': 0}
    for s, v in P['speakers'].items():
        if v.get('known'):                                            # raised.py's: settled already
            v.setdefault('rp', -1); continue
        r, n = rp_share(d, by[s][:80], prons)
        k = 'rp' if r >= RP_FROM else 'ga' if r <= GA_TO else 'neither'
        v['rp'], v['accent'], v['drop'] = round(r, 2), 'rp' if k == 'rp' else None, k == 'neither' or n < 20
        tally[k] += 1
    (d / 'picked.json').write_text(json.dumps(P), encoding='utf-8')
    print(tally, ' '.join(f"{s}:{v['rp']}" for s, v in sorted(P['speakers'].items(), key=lambda x: x[1]['rp'])))


if __name__ == '__main__':
    a, opt = sys.argv[1:], {}
    for flag in ('--hours', '--each'):
        if flag in a:
            k = a.index(flag); opt[flag] = float(a[k + 1]); del a[k:k + 2]
    if a[:1] == ['pick'] and len(a) == 3:
        pick(Path(a[1]), Path(a[2]), opt.get('--hours', 22), opt.get('--each', 20))
    elif a[:1] == ['accents'] and len(a) == 2:
        accents(Path(a[1]))
    else:
        raise SystemExit(__doc__)
