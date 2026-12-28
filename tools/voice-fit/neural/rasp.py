"""rasp.py: how rough a voice is, by how closely each cycle of it repeats the one before.

  <venv python> tools/voice-fit/neural/rasp.py <run dir or .pt> <data dir>

A clear voice repeats itself; a raspy one has noise between its harmonics, or every other cycle different.
For each band, dB of what repeats over what doesn't, in voiced frames, and `sub`: the share of frames that
repeat better every two cycles than every one, which is what's heard as creak or gravel. Prints it for the held-out
lines as recorded, as the vocoder says them from the recording's own mel (the ceiling), and as the pair says them,
then for the game's announcers pushed up in pitch and in effort.
"""
import sys
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfiltfilt
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
SR, HOP = 24000, 240
BANDS = (80, 1000), (1000, 2500), (2500, 5000)
SOS = [butter(4, b, 'bandpass', fs=SR, output='sos') for b in BANDS]


def rasp(x, f0):
    """[dB of the three bands, share of frames that are sub] for samples and their pitch a frame, over voiced frames."""
    x = np.asarray(x, np.float64); T = min(len(f0), len(x) // HOP); Y = [sosfiltfilt(s, x) for s in SOS]
    e = np.array([np.sum(x[t * HOP:(t + 1) * HOP] ** 2) for t in range(T)]); loud = np.flatnonzero(e > np.percentile(e, 95) * 0.02)
    R = [[], [], []]; sub = []
    for t in loud[::2]:
        P = SR / f0[t]; n = int(2.5 * P); c = t * HOP + HOP // 2; a = c - n // 2 - int(P)
        if a < 0 or a + n + int(2.3 * P) >= len(x): continue
        def at(y, lo, hi):
            u = y[a:a + n]; W = np.lib.stride_tricks.sliding_window_view(y[a + lo:a + hi + n], n)
            r = W @ u / (np.sqrt((W ** 2).sum(1) * (u @ u)) + 1e-12); k = int(r.argmax()); return r[k], lo + k
        r1, k = at(Y[0], int(P * 0.88), int(P * 1.12) + 1)
        if r1 < 0.6: continue                                          # not voiced, or its pitch is wrong
        r2, _ = at(Y[0], int(k * 1.94), int(k * 2.06) + 2); sub.append(r2 > r1 + 0.02)
        for i, y in enumerate(Y):
            r = r1 if i == 0 else at(y, k - 2, k + 3)[0]
            r = min(max(r, 0.01), 0.9999); R[i].append(10 * np.log10(r / (1 - r)))
    return [float(np.mean(r)) if r else np.nan for r in R] + [100 * float(np.mean(sub)) if sub else np.nan]


def table(name, rows):
    m = np.nanmean(np.array(rows), 0); print(f'{name:44s} {m[0]:6.1f} {m[1]:6.1f} {m[2]:6.1f} dB   sub {m[3]:4.1f}%', flush=True)


def main(run, d):
    import json
    import torch                                   # here, since raised.py's workers want rasp() without it
    torch.set_grad_enabled(False)
    from model import Mel
    from say import load
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'
    ac, vo, c = load(run); ac, vo, mel = ac.to(dev), vo.to(dev), Mel().to(dev); f = Path(d) / 'flat'
    S = {s['name']: s for s in json.loads((f / 'index.json').read_text())['speakers']}
    D = {k: np.load(f / f'{k}.npy', mmap_mode='r') for k in ('audio', 'cond', 'phone', 'f0', 'effort')}
    G = lambda k, a, n: torch.from_numpy(np.array(D[k][a:a + n]))[None].to(dev)
    who = lambda s: torch.tensor([c['speakers'].index(s)], device=dev)
    num = lambda l: int(l[2].split('_')[1])
    def three(names, pick, n):
        r = [[], [], []]
        for s in names:
            for a, k, _ in [l for l in S[s]['lines'] if pick(num(l))][:n]:
                x = np.array(D['audio'][a * HOP:(a + k) * HOP], np.float32) / 32768; f0 = np.array(D['f0'][a:a + k]); F = G('f0', a, k)
                m = mel(torch.from_numpy(x)[None].to(dev))[:, :, :k]
                r[0].append(rasp(x, f0)); r[1].append(rasp(vo(m, F)[0].cpu().numpy(), f0))
                r[2].append(rasp(vo(ac(G('cond', a, k), G('phone', a, k).long(), F, who(s), G('effort', a, k)), F)[0].cpu().numpy(), f0))
        return r
    cast = [s for s in ('p345', 'p311', 'p302', 'p334', 'p297', 'p318') if s in S]
    print(f"{'':44s}  <1k   1-2.5k 2.5-5k")
    for title, names, pick, n in (('announcers, calm', cast, lambda i: i <= 24, 5), ('raised, everybody', [s for s in S if any(num(l) == 5001 for l in S[s]['lines'])][::4], lambda i: i == 5001, 1)):
        for t, r in zip(('recorded', 'ceiling', 'SIBYL'), three(names, pick, n)): table(f'{title}: {t}', r)
    for e in (0, 2):
        for st in (0, 4, 7, 10):
            r = []
            for s in cast:
                for a, k, _ in [l for l in S[s]['lines'] if num(l) <= 24][5:8]:
                    F = G('f0', a, k) * 2 ** (st / 12)
                    r.append(rasp(vo(ac(G('cond', a, k), G('phone', a, k).long(), F, who(s), torch.full_like(F, float(e))), F)[0].cpu().numpy(), F[0].cpu().numpy()))
            table(f'announcers, effort {e}, up {st} semitones', r)
    for s in cast:
        r = three([s], lambda i: i <= 24, 5); table(f'{s} recorded', r[0]); table(f'{s} SIBYL', r[2])


if __name__ == '__main__':
    main(*sys.argv[1:3])
