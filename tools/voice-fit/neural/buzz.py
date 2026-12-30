"""How much of a machine a voice sounds, band by band, over its vowels: people, those recordings through the vocoder, and the game's.

  <venv python> tools/voice-fit/neural/buzz.py <data dir> <run .pt> <dir> ...        folders web/calls.mjs made

per  how alike one cycle is to the next, 100 a machine
env  how deep the band's loudness beats at the pitch, 0 to 100: sharp pulses low down are buzz, and a breath that doesn't beat is hiss
What SOFT in client/shared/sibyl/voice.js is set by. People, 2026-12-29: env 46 under 1 kHz and about 40 over 5; per 68 at 1.5 kHz."""
import sys, json, numpy as np, torch
from pathlib import Path
from scipy.signal import hilbert
from effort import VOWELS
from model import HOP, SR, Vocoder, Mel
B = [(100, 1000), (1000, 2000), (2000, 3500), (3500, 5000), (5000, 8000), (8000, 11500)]
def buzz(x, f0, ph):
    x = np.asarray(x, float); n = min(len(ph), len(f0), len(x) // HOP); X = np.fft.rfft(x); hz = np.fft.rfftfreq(len(x), 1 / SR); t = np.flatnonzero(VOWELS[ph[:n]] & (f0[:n] > 50)); lev = np.array([np.square(x[max(0, a * HOP - 200):a * HOP + 200]).mean() for a in t]); t = t[lev > np.percentile(lev, 90) / 100][::2]; out = np.full((len(B), 2, len(t)), np.nan)
    for b, (lo, hi) in enumerate(B):
        y = np.fft.irfft(X * ((hz >= lo) & (hz < hi)), len(x)); e = np.abs(hilbert(y))
        for i, a in enumerate(t):
            P = SR / f0[a]; L = int(2.5 * P); s = a * HOP - int(1.75 * P)
            if s < 0 or s + L + int(1.1 * P) + 2 > len(x): continue
            u = y[s:s + L]; best = 0
            for k in range(int(P * .94), int(P * 1.06) + 2): v = y[s + k:s + k + L]; best = max(best, u @ v / np.sqrt((u @ u) * (v @ v) + 1e-20))
            q = e[s:s + int(round(2 * P)) + 1]; m = np.abs((q * np.exp(-2j * np.pi * np.arange(len(q)) / P)).mean()) * 2 / (q.mean() + 1e-12); out[b, :, i] = best, m
    return out
def say(name, Q):
    M = np.concatenate([buzz(*q) for q in Q], 2); M = np.nanmean(M, 2); print(f'{name:34}', ' '.join(f'{100 * v:4.0f}' for v in M[:, 0]), ' |', ' '.join(f'{100 * v:4.0f}' for v in M[:, 1]), flush=True); return M
if __name__ == '__main__':
    f = Path(sys.argv[1]) / 'flat'; S = {s['name']: s for s in json.loads((f / 'index.json').read_text())['speakers']}; D = {k: np.load(f / f'{k}.npy', mmap_mode='r') for k in ('audio', 'phone', 'f0', 'effort')}
    ck = torch.load(sys.argv[2], map_location='cpu', weights_only=False); sd = ck.get('vocoder', ck.get('vo', ck)); vo = Vocoder(); vo.load_state_dict({k.removeprefix('vo.'): v for k, v in sd.items() if 'win' not in k}, strict=False); vo = vo.cuda().eval(); mel = Mel().cuda()
    hot = lambda l: int(l[2].split('_')[1]) > 5000
    get = lambda l: (np.array(D['audio'][l[0] * HOP:(l[0] + l[1]) * HOP], float) / 32768, np.array(D['f0'][l[0]:l[0] + l[1]], float), np.array(D['phone'][l[0]:l[0] + l[1]]))
    def through(q):
        with torch.no_grad(): m = mel(torch.tensor(q[0], dtype=torch.float32).cuda()[None]); T = min(m.shape[-1], len(q[1])); y = vo(m[..., :T], torch.tensor(q[1][:T], dtype=torch.float32).cuda()[None]); y = y.squeeze().cpu().numpy(); return y, q[1][:T], q[2][:T]
    print(' ' * 34, 'per:  .5  1.5 2.7 4.2 6.5 9.7k | env, the same')
    for sex, who in (('men', ['g53', 'l8629', 'g48', 'g46', 'l4788', 'l374']), ('women', ['p297', 'p318'] + [n for n in ('g11', 'g12') if n in S])):
        for kind, k in (('calm', False), ('raised', True)):
            L = [get(l) for w in who if w in S for l in [l for l in S[w]['lines'] if hot(l) == k][:6]]
            if L: say(f'{sex}, {kind}, people', L); say(f'{sex}, {kind}, through the vocoder', [through(q) for q in L])
        for dn in sys.argv[3:]:
            d = Path(dn); R = json.loads((d / 'rows.json').read_text())
            for kind, k in (('calm', 0), ('calls', 1)):
                Q = [(np.fromfile(d / f'{i}.f32', np.float32), np.fromfile(d / f'{i}.f0', np.float32), np.fromfile(d / f'{i}.ph', np.int32)) for i, r in enumerate(R) if (r['excite'] > 0) == k and (r['sex'] == 'male') == (sex == 'men')]
                if Q: say(f'{sex}, {kind}, game {d.name}', Q[:24])
