"""raised.py: the lines people raised their voices in, made ready for vctk-dict.mjs, MFA and prep.py.

  <venv python> -I tools/voice-fit/neural/raised.py libri <LibriTTS/train-clean-...> <out dir> [--had <libri dir>] [--procs 5]
  <venv python> -I tools/voice-fit/neural/raised.py lombard <lombardgrid wav folder> <out dir>

libri     measures every line of every speaker good enough for libri.py: its pitch and the balance of its
          spectrum, a second at a time, against that speaker's own middle. Takes the lines with a raised
          second in them (PITCH semitones up and TILT dB brighter, both at once), and for a speaker SIBYL
          hasn't had, some of their plain lines too, or effort.py would have no middle to measure from.
          --had names the folder an earlier libri.py pick is in, whose lines aren't taken twice.
lombard   every line of Lombard Grid (CC BY 4.0), whose names spell out what was said.

Both write <out dir>/picked.json in libri.py's shape. A raised line is numbered from 5001.
"""
import os
for v in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ[v] = '1'
import json, re, sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / 'ddsp')]
from rasp import rasp
from libri import MIN_S, MAX_S, QUIET, SR, TOP, read, readable, seconds

PITCH, TILT = 3.0, 1.5          # what counts as raised, over the speaker's own middle, for a second together
PLAIN_X, PLAIN_S = 1.5, 180     # plain speech for a new speaker: this many times their raised, and at least this many seconds
MOST_S = 900                    # of raised lines from one speaker
STEP, WIN = 480, 1024           # a look every 20 ms
GRAVEL = 8.0                    # % of a raised line that may repeat every two cycles and not every one (rasp.py): 3 is usual


def look(x):
    """(pitch Hz or 0, dB of 1 to 4 kHz over 80 Hz to 1 kHz, dB) every 20 ms. The pitch is an autocorrelation's peak, 65 to 520 Hz."""
    T = max(1, len(x) // STEP); V = np.lib.stride_tricks.sliding_window_view(np.pad(x, (WIN // 2, WIN)), WIN)[::STEP][:T]
    P = np.abs(np.fft.rfft((V - V.mean(1, keepdims=True)) * np.hanning(WIN).astype(np.float32), 2 * WIN, axis=1)) ** 2
    hz = SR / (2 * WIN); c = lambda f: int(round(f / hz))
    lo, hi = P[:, c(80):c(1000)].sum(1) + 1e-9, P[:, c(1000):c(4000)].sum(1) + 1e-9
    Q = P.copy(); Q[:, c(1500):] = 0                                   # the harmonics that carry the pitch
    r = np.fft.irfft(Q, axis=1)[:, :WIN]; a, b = SR // 520, SR // 65
    w = np.correlate(np.hanning(WIN), np.hanning(WIN), 'full')[WIN - 1:]; r = r / (r[:, :1] + 1e-9) / (w / w[0] + 1e-3)
    r = r[:, a:b]; k = r.argmax(1); top = r[np.arange(T), k]
    # the shortest lag nearly as good, or a high voice reads an octave down
    k = np.argmax(r > 0.9 * top[:, None], 1); near = np.arange(T)
    for _ in range(12):
        up = np.minimum(k + 1, r.shape[1] - 1); go = r[near, up] > r[near, k]; k = np.where(go, up, k)
    e = 10 * np.log10(lo + hi)
    return np.where((top > 0.55) & (e > np.percentile(e, 95) - 25), SR / (a + k), 0), 10 * np.log10(hi / lo), e


def second(v, on):
    """v averaged over a second round each frame, over the frames that count, or -99 where few do."""
    k = np.ones(50); n = np.convolve(on, k, 'same'); s = np.convolve(np.where(on, v, 0), k, 'same')
    return np.where(n >= 15, s / np.maximum(n, 1), -99)


def speaker(job):
    spk, d = job
    L = []
    for w in sorted(Path(d).glob('*/*.wav')):
        t = w.with_suffix('.normalized.txt')
        if t.exists() and MIN_S <= seconds(w) <= MAX_S:
            s = t.read_text(encoding='utf-8').strip()
            if readable(s): L.append((str(w), s, seconds(w)))
    if len(L) < 20: return spk, None
    snr, top, M = [], [], []
    for i, (w, _, _) in enumerate(L):
        x = read(w); p, t, e = look(x); M.append((p, t))
        if i % max(1, len(L) // 10) == 0:                              # libri.py's own measures, on ten of them
            n = len(x) // 480; X = x[:n * 480].reshape(n, 480); g = 10 * np.log10((X ** 2).mean(1) + 1e-10)
            snr.append(np.percentile(g, 90) - np.percentile(g, 5))
            P = np.abs(np.fft.rfft(X[g > np.percentile(g, 60)] * np.hanning(480), axis=1)) ** 2
            top.append(10 * np.log10(P[:, 160:220].mean() / P[:, 40:80].mean()))
    p, t = np.concatenate([m[0] for m in M]), np.concatenate([m[1] for m in M])
    if (p > 0).sum() < 500: return spk, None
    f0, mid = float(np.median(p[p > 0])), float(np.median(t[p > 0]))
    up = []
    for q, u in M:
        on = q > 0; a = second(12 * np.log2(np.maximum(q, 1) / f0), on); b = second(u - mid, on)
        up.append(float(((a > PITCH) & (b > TILT)).mean() * len(q) * STEP / SR))   # seconds of it
    out = []
    for (w, s, sec), u, (q, _) in zip(L, up, M):
        if u > 0.4:                                                    # raised: but shouted, or growled?
            on = np.flatnonzero(q > 0); f = np.interp(np.arange(len(q) * 2) / 2, on, q[on])
            if not rasp(read(w), f)[3] <= GRAVEL: continue
        out.append((w, s, sec, u))
    return spk, {'snr': float(np.median(snr)), 'top': float(np.median(top)), 'f0': f0, 'lines': out, 'gravel': len(L) - len(out)}


def libri(root, out, had, procs):
    jobs = [('l' + d.name, str(d)) for d in sorted(Path(root).iterdir()) if d.is_dir()]
    with ProcessPoolExecutor(procs) as ex:
        R = [(s, r) for s, r in ex.map(speaker, jobs) if r and r['snr'] >= QUIET and r['top'] >= TOP]
    H = json.loads((had / 'picked.json').read_text(encoding='utf-8')) if had else {'speakers': {}, 'lines': []}
    taken = {Path(l['wav']).name for l in H['lines']}
    S, L, hot, plain, growled = {}, [], 0, 0, 0
    for spk, r in R:
        known = spk in H['speakers'] and not H['speakers'][spk].get('drop')
        U = sorted((l for l in r['lines'] if l[3] > 0.4 and Path(l[0]).name not in taken), key=lambda l: -l[3] / l[2])
        got = 0; mine = []; growled += r['gravel']
        for w, text, sec, _ in U:
            if got > MOST_S: break
            mine.append({'name': f'{spk}_{5001 + len(mine)}', 'spk': spk, 'wav': w, 'text': text}); got += sec
        if got < (8 if known else 25): continue                         # not worth a new voice
        S[spk] = {'sex': 'F' if r['f0'] > 155 else 'M', 'accent': None, 'snr': round(r['snr'], 1), 'top': round(r['top'], 1), 'f0': round(r['f0'])}
        if known: S[spk].update(accent=H['speakers'][spk]['accent'], known=True)
        else:
            t = 0; P = [l for l in r['lines'] if l[3] == 0]
            for i, (w, text, sec, _) in enumerate(P[::max(1, int(len(P) / 60))], 1):
                if t > max(PLAIN_S, got * PLAIN_X): break
                mine.append({'name': f'{spk}_{i:04d}', 'spk': spk, 'wav': w, 'text': text}); t += sec
            plain += t
        L += mine; hot += got
    out.mkdir(parents=True, exist_ok=True)
    (out / 'picked.json').write_text(json.dumps({'speakers': S, 'lines': L}), encoding='utf-8')
    n = sum(s in H['speakers'] for s in S)
    print(f'{len(jobs)} speakers, {len(R)} clean enough, {len(S)} taken ({n} already known): {hot / 3600:.2f} h of lines with a raised voice in them, {plain / 3600:.2f} h plain, {growled} raised lines left out as gravel')


COMMAND = dict(b='Bin', l='Lay', p='Place', s='Set'); COLOUR = dict(b='blue', g='green', r='red', w='white')
PREP = dict(a='at', b='by', i='in', w='with'); ADVERB = dict(a='again', n='now', p='please', s='soon')
DIGIT = dict(zip('z123456789', 'zero one two three four five six seven eight nine'.split()))


def lombard(root, out):
    """s2_l_bbim3a.wav: speaker 2, Lombard (l) or plain (p), 'Bin blue in M three again'."""
    S, L, skip = {}, [], 0; by = {}
    for w in sorted(Path(root).rglob('*.wav')):
        m = re.fullmatch(r's(\d+)_([lp])_([blps])([bgrw])([abiw])([a-z])([z1-9])([anps])', w.stem)
        if m: by.setdefault('g' + m[1], []).append((w, m))
        else: skip += 1
    for spk, W in by.items():
        f = []
        n = {'l': 5000, 'p': 0}
        for w, m in W:
            if m[6] == 'a': skip += 1; continue                         # ORACLE would read the letter as the word 'a'
            n[m[2]] += 1
            letter = 'zed' if m[6] == 'z' else m[6].upper()
            L.append({'name': f'{spk}_{n[m[2]]:04d}', 'spk': spk, 'wav': str(w),
                      'text': f'{COMMAND[m[3]]} {COLOUR[m[4]]} {PREP[m[5]]} {letter} {DIGIT[m[7]]} {ADVERB[m[8]]}.'})
            if m[2] == 'p' and len(f) < 10:
                import soundfile as sf
                from scipy.signal import resample_poly
                x, sr = sf.read(w, dtype='float32'); x = x if x.ndim == 1 else x.mean(1)
                q = look(resample_poly(x, SR, sr).astype(np.float32))[0]; f.append(np.median(q[q > 0]) if (q > 0).any() else np.nan)
        S[spk] = {'sex': 'F' if np.nanmedian(f) > 155 else 'M', 'accent': 'rp', 'known': True, 'f0': round(float(np.nanmedian(f)))}
    out.mkdir(parents=True, exist_ok=True)
    (out / 'picked.json').write_text(json.dumps({'speakers': S, 'lines': L}), encoding='utf-8')
    print(f"{len(S)} speakers ({sum(v['sex'] == 'M' for v in S.values())} men), {len(L)} lines, {skip} files left out")


if __name__ == '__main__':
    a, opt = sys.argv[1:], {}
    for flag in ('--had', '--procs'):
        if flag in a:
            k = a.index(flag); opt[flag] = a[k + 1]; del a[k:k + 2]
    if a[:1] == ['libri'] and len(a) == 3:
        libri(Path(a[1]), Path(a[2]), Path(opt['--had']) if '--had' in opt else None, int(opt.get('--procs', 5)))
    elif a[:1] == ['lombard'] and len(a) == 3:
        lombard(Path(a[1]), Path(a[2]))
    else:
        raise SystemExit(__doc__)
