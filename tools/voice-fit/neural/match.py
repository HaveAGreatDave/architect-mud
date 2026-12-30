"""match.py: every speaker on air set back to the tone of their own recordings (README.md, "Marked by critics").

  <venv python> tools/voice-fit/neural/match.py <data dir> <run dir or .pt> <out.pt> [--steps 600] [--hold 0.2] [--near 10]

A long run leaves some speakers a decibel or three dark or bright against how they were recorded. Everything is held still
here but a speaker's own row in the acoustic half, and that's moved until their calm vowels, through the vocoder, have on
average the spectrum the recordings have, in twenty bands. `--near` keeps each vowel as close to
theirs as it was: with only the average asked for, the tone came right and the vowels got a tenth worse (0.525 to 0.585).
`--hold` keeps a row near where it was, since it's also what makes the speaker sound like themself.
"""
import sys, time
from pathlib import Path
import numpy as np
import torch
import torch.nn.functional as F
sys.path.insert(0, str(Path(__file__).resolve().parent))
from train import Data, AIR, DEV
from effort import VOWELS
from model import Acoustic, Vocoder, Mel, grow

AT_ONCE, EACH, LONG = 6, 6, 200         # speakers a step, crops of each, frames a crop
DB = 8.686                              # a mel is a natural log of amplitude


def main():
    opt = lambda k, d: float(sys.argv[sys.argv.index(k) + 1]) if k in sys.argv else d
    steps, hold, near = int(opt('--steps', 600)), opt('--hold', 0.2), opt('--near', 10)
    data, run, out = [Path(a) for a in sys.argv[1:4]]
    c = torch.load(run / 'last.pt' if run.is_dir() else run, map_location='cpu', weights_only=True)
    cast = {s for s in c['speakers'] if s[0] == 'p' or s in AIR}
    D = Data(data, only=cast); rng = np.random.default_rng(1)
    ac, vo, mel = Acoustic(len(c['speakers'])).to(DEV).requires_grad_(False), Vocoder().to(DEV).requires_grad_(False), Mel().to(DEV)
    ac.load_state_dict(grow(c['ac'])); vo.load_state_dict(c['vo'])
    here = torch.tensor([c['speakers'].index(s) for s in D.speakers], device=DEV)
    was = ac.spk.weight[here].clone(); move = torch.zeros_like(was, requires_grad=True); size = was.std()
    adam = torch.optim.Adam([move], 0.02 * size.item()); vowel = torch.from_numpy(VOWELS).to(DEV).float()
    lines = [np.flatnonzero((D.k == k) & ~D.hot & (D.n > LONG + 1)) for k in range(len(D.speakers))]

    far = None
    def off(ks, each):
        """dB each speaker is over their recordings in each of twenty bands, over the vowels of `each` crops"""
        B = [D.batch(each, LONG, rng, lines[k]) for k in ks]; co, p, f, k, x, e = (torch.cat(q) for q in zip(*B))
        with torch.autocast(DEV, dtype=torch.float16): m = ac(co, p, f, (was + move)[k], e)
        m = m.float(); real = mel(x); T = real.shape[2]; made = mel(vo(m, f))[:, :, :T]
        v = vowel[p][:, :T]; d = ((made - real) * v[:, None]).view(len(ks), each, 100, T).sum((1, 3)) / v.view(len(ks), -1).sum(1)[:, None]
        nonlocal far; far = ((made - real).abs().mean(1) * v).sum() / v.sum()
        return F.avg_pool1d(d[:, None], 5)[:, 0] * DB

    def report(tag):
        rng.bit_generator.state = np.random.default_rng(2).bit_generator.state; q = []       # the same crops before and after
        with torch.no_grad(): d = torch.cat([(off([k], 24), q.append(far.item()))[0] for k in range(len(D.speakers))]).cpu()
        # the first six are under 1 kHz and the next seven 1 to 4, effort.py's two sides
        b = d[:, 6:13].mean(1) - d[:, :6].mean(1); air = torch.tensor([s in AIR for s in D.speakers])
        print(f'{tag}: a band is {d.abs().mean():.2f} dB off, on air {d[air].abs().mean():.2f}; bright {b.mean():+.2f} dB, on air {b[air].mean():+.2f}, worst {b[b.abs().argmax()]:+.2f} ({D.speakers[int(b.abs().argmax())]}); vowels {np.mean(q):.3f} from theirs', flush=True)
    report('before'); t = time.time()
    for i in range(steps):
        l = off(rng.choice(len(D.speakers), AT_ONCE, replace=False), EACH).pow(2).mean() + near * far + hold * (move / size).pow(2).mean()
        adam.zero_grad(set_to_none=True); l.backward(); adam.step()
        for g in adam.param_groups: g['lr'] = 0.02 * size.item() * min(1, 2 * (1 - i / steps))
    report(f'after {steps} steps, {time.time() - t:.0f} s'); print(f'a row moved {100 * (move.norm(dim=1) / was.norm(dim=1)).mean():.0f}% of its length')
    with torch.no_grad(): ac.spk.weight[here] = was + move
    c['ac'] = {k: v.cpu() for k, v in ac.state_dict().items()}
    torch.save({k: c[k] for k in ('ac', 'vo', 'speakers', 'f0med', 'steps') if k in c}, out)


if __name__ == '__main__':
    main()
