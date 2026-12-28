"""pack.py: a trained run as one small file a browser can read (tools/voice-fit/neural/README.md).

  <venv python> tools/voice-fit/neural/pack.py <run dir or .pt> <out dir>

Writes voice-int8.bin and voice-f16.bin. Each is a uint32 length, that many bytes of JSON, then
the weights: {name: {shape, at, kind}} with kind 'i8' (one float32 scale a row, then the bytes),
'f16' or 'f32'. Only matrices are squeezed; biases, norms and gains stay f32. The two are the
same voice at two sizes, so a listener can say whether the small one costs anything.

Also writes parity.npz-free test data, parity.json + parity.bin: a held-out set of inputs with
the mel and sound PyTorch makes of them, for check.mjs.
"""
import json, struct, subprocess, sys, tempfile
from pathlib import Path
import numpy as np
import torch
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
sys.path.insert(0, str(HERE))
from feats import PHONES, TRACK, LOG, USE
from model import Acoustic, Vocoder, SR, HOP, NFFT, NMEL, grow


def pack(c, small, meta, path):
    dirs, blob, at = {}, [], 0
    for m in ('ac', 'vo'):
        for k, v in c[m].items():
            a = v.float().numpy()
            if k == 'inp.weight':
                a = a.reshape(a.shape[0], -1)                       # (out, in * 7): a convolution is a matrix on a window
            elif k.endswith('dw.weight'):
                a = a[:, 0]
            if a.ndim == 2 and a.size > 4096 and small == 'i8':
                s = np.abs(a).max(1, keepdims=True) / 127
                s[s == 0] = 1
                b = s.astype('<f4').tobytes() + np.round(a / s).astype(np.int8).tobytes(); kind = 'i8'
            elif a.ndim == 2 and small == 'f16':
                b = a.astype('<f2').tobytes(); kind = 'f16'
            else:
                b = a.astype('<f4').tobytes(); kind = 'f32'
            b += b'\0' * (-len(b) % 4)
            dirs[f'{m}.{k}'] = {'shape': list(a.shape), 'at': at, 'kind': kind}
            blob.append(b); at += len(b)
    head = json.dumps({**meta, 'tensors': dirs}, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    path.write_bytes(struct.pack('<I', len(head)) + head + b''.join(blob))
    print(f'{path.name}: {path.stat().st_size / 1e6:.1f} MB')


@torch.no_grad()
def main():
    also = sys.argv.pop(sys.argv.index('--also') + 1).split(',') if '--also' in sys.argv else []
    run, out = Path(sys.argv[1]), Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    c = torch.load(run / 'last.pt' if run.is_dir() else run, map_location='cpu', weights_only=True)
    # LibriTTS's readers taught it; they aren't cast, and their rows would be 60 KB of every download
    keep = [i for i, s in enumerate(c['speakers']) if s[0] == 'p' or s in also]
    c['ac'] = {**grow(c['ac']), 'spk.weight': c['ac']['spk.weight'][keep]}; c['speakers'] = [c['speakers'][i] for i in keep]
    n = lambda m: 1 + max(int(k.split('.')[1]) for k in c[m] if k.startswith('blocks.'))
    meta = {'sr': SR, 'hop': HOP, 'fft': NFFT, 'mel': NMEL, 'phones': PHONES, 'track': TRACK, 'log': LOG, 'use': USE,
            'speakers': c['speakers'], 'f0med': [round(float(c['f0med'][s]), 2) for s in c['speakers']],
            'layers': {'ac': n('ac'), 'vo': n('vo')}, 'dil': [1, 2, 4, 1]}
    pack(c, 'i8', meta, out / 'voice-int8.bin'); pack(c, 'f16', meta, out / 'voice-f16.bin')

    # the parity set: game lines from both voices, as say.py feeds them
    from say import inputs
    ac, vo = Acoustic(len(c['speakers'])).eval(), Vocoder().eval()
    ac.load_state_dict(c['ac']); vo.load_state_dict(c['vo'])
    lines = [l for l in json.load(open(HERE.parent / 'ddsp/gate-set.json', encoding='utf-8'))['lines'] if l['src'] != 'harvard'][::30][:4]
    idx, blob, at = [], [], 0
    def put(x):
        nonlocal at
        b = np.ascontiguousarray(x).astype('<f4').tobytes(); blob.append(b); at += len(b); return at - len(b)
    for sex, spk in (('male', 'p360'), ('female', 'p361')):
        with tempfile.TemporaryDirectory() as d:
            lf = Path(d) / 'l.json'; lf.write_text(json.dumps(lines), encoding='utf-8')
            subprocess.run(['node', str(ROOT / 'tools/voice-fit/ddsp/export.mjs'), str(ROOT / f'data/voice/natural-{sex}.json'), str(lf), d, '--tracks-only'],
                           check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
            L = json.load(open(Path(d) / 'index.json', encoding='utf-8'))['lines']
            for l in lines:
                k = str(l['id']); s = c['speakers'].index(spk)
                co, ph, f0 = inputs(d, L[k], k, c['f0med'][spk])
                e = len(idx) % 3 * 0.75                                       # effort: none, some, a lot
                m = ac(co, ph, f0, torch.tensor([s]), torch.full_like(f0, e)); y = vo(m, f0)
                tr = np.fromfile(Path(d) / f'{k}.f32', np.float32)
                idx.append({'text': l['text'], 'speaker': s, 'line': {'frames': L[k]['frames'], 'frame': L[k]['frame'], 'trace': L[k]['trace'], 'effort': e},
                            'T': co.shape[1], 'tracks': [put(tr), tr.size], 'f0': [put(f0[0].numpy()), f0.shape[1]],
                            'cond': [put(co[0].numpy()), co[0].numel()], 'melOut': [put(m[0].T.numpy()), m[0].numel()], 'audio': [put(y[0].numpy()), y.shape[1]]})
    (out / 'parity.json').write_text(json.dumps(idx)); (out / 'parity.bin').write_bytes(b''.join(blob))
    print(f'{len(idx)} parity lines')


if __name__ == '__main__':
    main()
