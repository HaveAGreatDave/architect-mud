"""say.py: the listening set: lines ORACLE speaks today beside the same lines through the neural stage.

  <venv python> tools/voice-fit/neural/say.py <run dir> <out dir> [--man p360] [--woman p361] [--n 6] [--against <run dir or .pt>] [--effort 0]

Takes n game lines a voice from ddsp/gate-set.json (banter and booth, never in VCTK) and writes
<line>-<sex>-oracle.wav (the worklet, as the game plays it) and <line>-<sex>-neural.wav: the same
tracks, timing and tune, with the pitch moved to the speaker's register. <out dir>/blind holds the
same pairs with the names hidden, for ddsp/listen.mjs. Then times both halves on one CPU thread,
which is where the game would have to run them. --against puts another trained voice in ORACLE's place,
as <line>-<sex>-before.wav, for asking whether a new run is better than the last. --effort is how hard the
neural side is told it's saying them (effort.py); the game's own big calls are web/excite.mjs's.
"""
import json, subprocess, sys, tempfile, time
from pathlib import Path
import numpy as np
import soundfile as sf
import torch
from scipy.signal import resample_poly
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
sys.path.insert(0, str(HERE))
from feats import cond, PHONE_IX, TRACK
from model import Acoustic, Vocoder, SR, grow
from prep import join_f0


def load(run, dev='cpu'):
    c = torch.load(Path(run) / 'last.pt' if Path(run).is_dir() else run, map_location=dev, weights_only=True)
    ac, vo = Acoustic(len(c['speakers'])), Vocoder()
    ac.load_state_dict(grow(c['ac'])); vo.load_state_dict(c['vo'])
    return ac.eval(), vo.eval(), c


def inputs(d, L, lid, f0med):
    """One exported line as the acoustic half reads it, at 10 ms frames."""
    tr = np.fromfile(Path(d) / f'{lid}.f32', np.float32).reshape(L['frames'], -1)
    trace = [t for t in L['trace'] if t['p'] != 'END']
    at = np.array([t['at'] for t in trace] + [L['frames'] * L['frame']]); t = np.arange(L['frames']) * L['frame']
    i = np.clip(np.searchsorted(at, t, side='right') - 1, 0, len(trace) - 1)
    aux = np.column_stack([[1.0 if trace[k].get('acc') else 0.0 for k in i], np.clip((t - at[i]) / np.maximum(at[i + 1] - at[i], 1e-3), 0, 1), t / t[-1]])
    f0 = join_f0(np.where(tr[:, TRACK.index('av')] > 0.05, tr[:, 0], 0))
    if f0 is None:
        f0 = np.maximum(tr[:, 0], 50)
    f0 = f0 * f0med / np.median(f0)
    ph = np.array([PHONE_IX[trace[k]['p']] for k in i])
    T = lambda x: torch.from_numpy(np.ascontiguousarray(x[::2]))[None]
    return T(cond(tr, aux)), T(ph).long(), T(f0.astype(np.float32))


@torch.no_grad()
def main():
    a, opt = sys.argv[1:], {}
    for flag in ('--man', '--woman', '--n', '--against', '--effort'):
        if flag in a:
            k = a.index(flag); opt[flag] = a[k + 1]; del a[k:k + 2]
    run, out, n = a[0], Path(a[1]), int(opt.get('--n', 6))
    out.mkdir(parents=True, exist_ok=True)
    ac, vo, c = load(run)
    old = load(opt['--against']) if '--against' in opt else None; base = 'before' if old else 'oracle'
    game = [l for l in json.load(open(HERE.parent / 'ddsp/gate-set.json', encoding='utf-8'))['lines'] if l['src'] != 'harvard']
    lines = game[::max(1, len(game) // n)][:n]
    torch.set_num_threads(1)
    ta = tv = secs = 0
    blind = out / 'blind'; (blind / 'wav').mkdir(parents=True, exist_ok=True)
    rng, pairs = np.random.default_rng(), []
    for sex, spk in (('man', opt.get('--man', 'p360')), ('woman', opt.get('--woman', 'p361'))):
        k = torch.tensor([c['speakers'].index(spk)])
        with tempfile.TemporaryDirectory() as d:
            lf = Path(d) / 'l.json'; lf.write_text(json.dumps(lines), encoding='utf-8')
            subprocess.run(['node', str(ROOT / 'tools/voice-fit/ddsp/export.mjs'), str(ROOT / f"data/voice/natural-{'male' if sex == 'man' else 'female'}.json"), str(lf), d],
                           check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
            idx = json.load(open(Path(d) / 'index.json', encoding='utf-8'))
            for l in lines:
                lid = str(l['id'])
                co, ph, f0 = inputs(d, idx['lines'][lid], lid, c['f0med'][spk])
                t0 = time.perf_counter(); m = ac(co, ph, f0, k, torch.full_like(f0, float(opt.get('--effort', 0)))); t1 = time.perf_counter(); y = vo(m, f0)[0].numpy(); t2 = time.perf_counter()
                ta += t1 - t0; tv += t2 - t1; secs += len(y) / SR
                o = resample_poly(np.fromfile(Path(d) / f'{lid}.raw', np.float32), 1, 2)     # 24 kHz too, so bandwidth doesn't give it away
                if old:
                    o = old[1](old[0](co, ph, f0, torch.tensor([old[2]['speakers'].index(spk)])), f0)[0].numpy()
                pair = {}
                for tag, w in ((base, o), ('neural', y)):
                    r = np.sqrt((w[np.abs(w) > np.abs(w).max() * 0.05] ** 2).mean())
                    w = w * 0.12 / r
                    w = w * min(1, 0.95 / np.abs(w).max())
                    sf.write(out / f'{lid}-{sex}-{tag}.wav', w, SR)
                    pair[tag] = ''.join(rng.choice(list('abcdefghjkmnpqrstuvwxyz23456789'), 10))
                    sf.write(blind / 'wav' / f'{pair[tag]}.wav', w, SR)
                a_, b_ = rng.permutation([base, 'neural']).tolist()
                pairs.append(({'text': l['text'], 'a': f'wav/{pair[a_]}.wav', 'b': f'wav/{pair[b_]}.wav'}, {'a': a_, 'b': b_}))
    rng.shuffle(pairs)
    json.dump([{'n': i, **p} for i, (p, _) in enumerate(pairs, 1)], open(blind / 'pairs.json', 'w'), indent=1)
    json.dump({str(i): k for i, (_, k) in enumerate(pairs, 1)}, open(blind / 'key.json', 'w'), indent=1)
    json.dump({'base': base, 'candidates': ['neural']}, open(blind / 'meta.json', 'w'), indent=1)
    json.dump({str(l['id']): l['text'] for l in lines}, open(out / 'lines.json', 'w'), indent=1)
    print(f'{len(lines) * 2} lines to {out}; one CPU thread: {secs / (ta + tv):.1f} times faster than real time '
          f'({1000 * ta / secs:.0f} ms acoustic and {1000 * tv / secs:.0f} ms vocoder per second of speech)')


if __name__ == '__main__':
    main()
