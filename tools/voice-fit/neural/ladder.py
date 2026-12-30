"""ladder.py: the human half of the four-way test, web/ladder.mjs's input.

  <venv python> -I tools/voice-fit/neural/ladder.py <vctk dir> <data dir> <out dir> [--set 2]

Takes held-out VCTK lines (nobody reads them in training), two from each of six speakers and no sentence
twice (--set 2 is other speakers), and writes <out dir>/human.json and human.bin: each recording, its mel, and ORACLE's tracks and phones
warped onto the person's own timing, with their own pitch.
"""
import json, re, sys
from pathlib import Path
import numpy as np
import torch
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from feats import PHONES
from model import Mel, HOP

# American, since most of the game's cast is, and three of each sex. The sentences are 3 to 7 seconds long.
LINES = {'p334': (4, 15), 'p345': (6, 12), 'p360': (9, 18), 'p301': (5, 13), 'p333': (7, 14), 'p361': (11, 20)}
SET2 = {'p311': (5, 13), 'p302': (3, 11), 'p363': (8, 14), 'p297': (4, 16), 'p318': (12, 19), 'p339': (6, 22)}


@torch.no_grad()
def main(vctk, data, out, lines):
    vctk, flat, out = Path(vctk), Path(data) / 'flat', Path(out)
    out.mkdir(parents=True, exist_ok=True)
    S = {s['name']: s for s in json.loads((flat / 'index.json').read_text())['speakers']}
    D = {k: np.load(flat / f'{k}.npy', mmap_mode='r') for k in ('audio', 'cond', 'phone', 'f0')}
    mel, idx, blob, at = Mel(), [], [], 0
    def put(x):
        nonlocal at
        b = np.ascontiguousarray(x).astype('<f4').tobytes(); blob.append(b); at += len(b)
        return [at - len(b), len(b) // 4]
    for spk, nums in lines.items():
        where = {n: (a, k) for a, k, n in S[spk]['lines']}
        for i in nums:
            name = f'{spk}_{i:03d}'; a, k = where[name]
            x = np.array(D['audio'][a * HOP:(a + k) * HOP], np.float32) / 32768
            m = mel(torch.from_numpy(x)[None])[0, :, :k].T.numpy()
            text = re.sub(r'\s+([,.])', r'\1', (vctk / 'txt' / spk / f'{name}.txt').read_text(encoding='utf-8').strip())
            idx.append({'name': name, 'speaker': spk, 'text': text, 'frames': k, 'audio': put(x), 'mel': put(m),
                        **{q: put(D[q][a:a + k]) for q in ('cond', 'phone', 'f0')}})
    (out / 'human.json').write_text(json.dumps({'phones': PHONES, 'lines': idx}, indent=1), encoding='utf-8')
    (out / 'human.bin').write_bytes(b''.join(blob))
    print(f'{len(idx)} lines, {sum(l["frames"] for l in idx) / 100:.0f} s of speech, in {out}')


if __name__ == '__main__':
    a, lines = sys.argv[1:], LINES
    if a[-2:] == ['--set', '2']: a, lines = a[:-2], SET2
    if len(a) != 3: raise SystemExit(__doc__)
    main(*a, lines)
