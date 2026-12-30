"""calls.py: how far a big call is from the same presenter's calm line, in the measures people's own raised voices were taken in.

  <venv python> tools/voice-fit/neural/calls.py <dir> ... [--words]        folders web/calls.mjs made

effort   how much harder the calls are said (effort.py's units), men and women apart: a full call asks for 2
opens    the loudest of the first vowel against the middle one of the rest, dB, and how many calls open more than 6 under
slope    dB louder a semitone higher, over all the calls together: a line whose pitch hardly moves says little by itself.
         Then how many calls that move by 1.5 semitones or more get quieter as they go up. People: 0.4 to 1.2
bright   how far the calm lines' balance is from the first folder's, dB, so put the voice in the game first. Effort is
         against the voice's own calm line, so one that got brighter all through would show only here
gravel   rasp.py's `sub`. ring is tone.py's
--words  how many words Whisper base.en gets wrong, calls and calm lines apart
"""
import json, re, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from effort import balance, smooth, STEP, VOWELS
from rasp import rasp
from tone import ring, thirds


def measure(d):
    M = []
    for i, r in enumerate(json.loads((d / 'rows.json').read_text(encoding='utf-8'))):
        x, f0, ph = (np.fromfile(d / f'{i}.{k}', t) for k, t in (('f32', np.float32), ('f0', np.float32), ('ph', np.int32)))
        b = balance(x); n = min(len(b), len(ph)); b = b[:n]; own = VOWELS[ph[:n]]; v = own & (b[:, 1] > np.percentile(b[:, 1], 95) - 25)
        st = 12 * np.log2(f0[:n] / r['own']); w = v.astype(float); p, l = smooth(st, w)[v], smooth(b[:, 1], w)[v]
        cut = np.flatnonzero(np.diff(np.concatenate([[0], own * (ph[:n] + 1)]))); tops = [b[s:e, 1].max() for s, e in zip(cut, [*cut[1:], n]) if own[s]]
        M.append({**r, 'bal': np.median(b[v, 0]), 'st': np.median(st[v]), 'hi': np.percentile(st[v], 95), 'slope': np.polyfit(p - p.mean(), l - l.mean(), 1)[0], 'spread': p.std(), 'pl': ((p - p.mean()) * (l - l.mean())).mean(),
                  'opens': tops[0] - np.median(tops), 'gravel': rasp(x, f0)[3], 'ring': ring(thirds(x / np.abs(x).max())).max()})
    return M


NUM = dict(zip('1234', 'one two three four'.split()), **{'10000': 'ten thousand', '4th': 'fourth'})


def words(d, W=[]):
    """(words wrong, words) of the calls, and of the calm lines"""
    import torch
    from scipy.signal import resample_poly
    from transformers import WhisperForConditionalGeneration as Net, WhisperProcessor as Pro
    if not W: W += [Pro.from_pretrained('openai/whisper-base.en', local_files_only=True), Net.from_pretrained('openai/whisper-base.en', local_files_only=True).eval().to('cuda' if torch.cuda.is_available() else 'cpu')]
    split = lambda s: ' '.join(NUM.get(q, q) for q in re.sub(r"[^a-z0-9' ]", ' ', s.lower().replace(',', '').replace('\u2019', "'").replace("that's", 'that is').replace("it's", 'it is').replace("we're", 'we are').replace("he's", 'he has')).split()).split()
    R = json.loads((d / 'rows.json').read_text(encoding='utf-8')); T = {0: [0, 0], 1: [0, 0]}
    for i in range(0, len(R), 16):
        x = [resample_poly(np.fromfile(d / f'{k}.f32', np.float32), 2, 3) for k in range(i, min(i + 16, len(R)))]
        with torch.no_grad(): H = W[0].batch_decode(W[1].generate(W[0]([q / np.abs(q).max() * 0.5 for q in x], sampling_rate=16000, return_tensors='pt').input_features.to(W[1].device), max_new_tokens=40), skip_special_tokens=True)
        for r, h in zip(R[i:], H):
            a, b = split(r['text']), split(h); D = list(range(len(b) + 1))
            for m, p in enumerate(a, 1):
                E = [m]
                for n, q in enumerate(b, 1): E.append(min(D[n] + 1, E[-1] + 1, D[n - 1] + (p != q)))
                D = E
            t = T[int(r['excite'] > 0)]; t[0] += min(D[-1], len(a)); t[1] += len(a)
    return T[1], T[0]


if __name__ == '__main__':
    first = None; heard = '--words' in sys.argv
    for d in map(Path, [a for a in sys.argv[1:] if a != '--words']):
        M = measure(d); calm = {w: np.mean([m['bal'] for m in M if m['who'] == w and not m['excite']]) for w in {m['who'] for m in M}}; big = [m for m in M if m['excite'] >= 0.6]; plain = [m for m in M if not m['excite']]
        g = lambda L, k, f=np.nanmean: f([m[k] for m in L]); e = lambda s: np.mean([(m['bal'] - calm[m['who']]) / STEP / m['excite'] for m in big if m['sex'] == s])
        first = first or calm; off = [calm[k] - first[k] for k in calm if k in first]
        w = max(big, key=lambda m: np.nan_to_num(m['gravel']))
        print(f"{d.name:12} effort at a full call: men {e('male'):+.2f}, women {e('female'):+.2f} | middle {g(big, 'st'):+.1f} st, highest {g(big, 'hi'):+.1f} | opens {g(big, 'opens', np.median):+.1f} dB, {sum(m['opens'] < -6 for m in big)} of {len(big)} under -6"
              f" | slope {sum(m['pl'] for m in big) / sum(m['spread'] ** 2 for m in big):+.2f}, {sum(m['slope'] < 0 for m in big if m['spread'] > 1.5)} of {sum(m['spread'] > 1.5 for m in big)} backwards | calm {np.mean(off):+.1f} dB bright, worst {max(off, key=abs):+.1f} | gravel {g(big, 'gravel'):.1f}%, worst {w['gravel']:.0f}% ({w['who']}), calm {g(plain, 'gravel'):.1f}% | ring {g(big, 'ring'):.1f}, calm {g(plain, 'ring'):.1f}", flush=True)
        if heard: print(f'{"":12} words Whisper got wrong: ' + ', '.join(f'{w} of {n} ({100 * w / n:.0f}%) in the {k}' for k, (w, n) in zip(('calls', 'calm lines'), words(d))), flush=True)
