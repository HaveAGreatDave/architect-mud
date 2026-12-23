"""train.py: trains the neural voice stage (tools/voice-fit/neural/README.md).

  <venv python> tools/voice-fit/neural/train.py <data dir> <run dir> --stage acoustic|vocoder|joint --minutes N
  <venv python> tools/voice-fit/neural/train.py <data dir> <run dir> --hours 8          all three, in turn

  acoustic   ORACLE's tracks -> the recording's mel. Quick.
  vocoder    the recording's mel -> the recording. The long one.
  joint      both together: the vocoder learns to sharpen the acoustic half's mel. Half of each
             batch stays on real mels, so the ceiling test still means something.

Carries on from <run dir>/last.pt if it's there, saves there every --save minutes (default 15)
and writes samples to <run dir>/samples beside it. Ctrl-C saves first. --speakers a,b trains on
those only. --batch N for a smaller card. --from <last.pt> starts a new run dir from another run's
weights: its speakers keep their places, and one it never heard starts as the average of its own.

Lines 001 to 024 of every speaker (Stella and the rainbow passage) are held out, so no
speaker reads a test sentence in training.
"""
import json, sys, time
from pathlib import Path
import numpy as np
import soundfile as sf
import torch
import torch.nn.functional as F
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from feats import cond
from model import Acoustic, Vocoder, Critics, Mel, MelLoss, SR, HOP, count

DEV = 'cuda' if torch.cuda.is_available() else 'cpu'
HELD = 24


class Data:
    """Every line end to end in main memory; a batch is a set of random crops, moved to the card."""
    def __init__(self, d, only=None):
        self.speakers, au, co, ph, f0, L = [], [], [], [], [], []
        at = 0
        self.f0med = {}
        for p in sorted(Path(d).glob('p*.npz')):
            if p.name.endswith('.tmp.npz') or (only and p.stem not in only):
                continue
            z = np.load(p)
            k = len(self.speakers); self.speakers.append(p.stem); self.f0med[p.stem] = float(z['f0med'])
            au.append(z['audio']); co.append(cond(z['tracks'], z['aux']).astype(np.float32)); ph.append(z['phone']); f0.append(z['f0'])
            for s, n, name in zip(z['start'], z['frames'], z['name']):
                L.append((at + int(s), int(n), k, int(str(name).split('_')[1]) <= HELD, str(name)))
            at += len(ph[-1])
        self.audio = torch.from_numpy(np.concatenate(au)); self.cond = torch.from_numpy(np.concatenate(co))
        self.phone = torch.from_numpy(np.concatenate(ph)).long(); self.f0 = torch.from_numpy(np.concatenate(f0))
        self.train = [l for l in L if not l[3]]; self.held = [l for l in L if l[3]]
        self.st = np.array([l[0] for l in self.train]); self.n = np.array([l[1] for l in self.train]); self.k = np.array([l[2] for l in self.train])
        self.hours = self.n.sum() / 360000

    def batch(self, B, T, rng):
        ok = np.flatnonzero(self.n > T + 1)
        i = rng.choice(ok, B, p=self.n[ok] / self.n[ok].sum())
        s = torch.from_numpy(self.st[i] + (rng.random(B) * (self.n[i] - T - 1)).astype(int))
        fr = s[:, None] + torch.arange(T + 1); sm = s[:, None] * HOP + torch.arange(T * HOP)
        mv = lambda x: x.pin_memory().to(DEV, non_blocking=True)
        return mv(self.cond[fr]), mv(self.phone[fr]), mv(self.f0[fr]), mv(torch.from_numpy(self.k[i])), mv(self.audio[sm]).float() / 32768

    def line(self, l):
        s, n, k = l[:3]
        return (self.cond[s:s + n][None].to(DEV), self.phone[s:s + n][None].to(DEV), self.f0[s:s + n][None].to(DEV),
                torch.tensor([k], device=DEV), self.audio[s * HOP:(s + n - 1) * HOP][None].to(DEV).float() / 32768)


class Run:
    def __init__(self, data, out, batch, start=None):
        self.D, self.out, self.B = data, Path(out), batch
        (self.out / 'samples').mkdir(parents=True, exist_ok=True)
        self.ac, self.vo, self.cr = Acoustic(len(data.speakers)).to(DEV), Vocoder().to(DEV), Critics().to(DEV)
        self.mel, self.ml = Mel().to(DEV), MelLoss().to(DEV)
        s = torch.from_numpy(np.random.default_rng(0).choice(len(data.cond), min(200000, len(data.cond)), replace=False))
        self.ac.mean.copy_(data.cond[s].mean(0)); self.ac.std.copy_(data.cond[s].std(0).clamp(min=1e-3))
        self.steps = {'acoustic': 0, 'vocoder': 0, 'joint': 0}
        self.rng = np.random.default_rng(); self.log = open(self.out / 'log.txt', 'a')
        self.oa = torch.optim.AdamW(self.ac.parameters(), 5e-4, betas=(0.9, 0.98))
        self.ov = torch.optim.AdamW(self.vo.parameters(), 3e-4, betas=(0.8, 0.95))
        self.oc = torch.optim.AdamW(self.cr.parameters(), 3e-4, betas=(0.8, 0.95))
        self.sg, self.sc = torch.amp.GradScaler(DEV), torch.amp.GradScaler(DEV)
        self.parts = {k: getattr(self, k) for k in ('ac', 'vo', 'cr', 'oa', 'ov', 'oc', 'sg', 'sc')}
        p = self.out / 'last.pt'
        if p.exists():
            c = torch.load(p, map_location=DEV, weights_only=True)
            if c['speakers'] != data.speakers:
                raise SystemExit(f'{p} was trained on other speakers; use a new run dir')
            for k, m in self.parts.items():
                m.load_state_dict(c[k])
            self.steps = c['steps']; self.say(f'carrying on from {self.steps}')
        elif start:
            c = torch.load(start, map_location=DEV, weights_only=True)
            w, had = c['ac']['spk.weight'], {s: i for i, s in enumerate(c['speakers'])}
            c['ac']['spk.weight'] = torch.stack([w[had[s]] if s in had else w.mean(0) for s in data.speakers])
            for k in ('ac', 'vo', 'cr'):               # the optimisers start fresh: their moments are for the old table
                self.parts[k].load_state_dict(c[k])
            self.say(f'from {start}: {len(had)} speakers known, {sum(s not in had for s in data.speakers)} new')

    def say(self, s):
        print(s, flush=True); self.log.write(s + '\n'); self.log.flush()

    def save(self):
        t = self.out / 'last.tmp'
        torch.save({**{k: m.state_dict() for k, m in self.parts.items()}, 'steps': self.steps, 'speakers': self.D.speakers, 'f0med': self.D.f0med}, t)
        t.replace(self.out / 'last.pt')

    def acoustic_step(self):
        c, p, f, k, x = self.D.batch(self.B * 2, 200, self.rng)
        with torch.no_grad():
            m = self.mel(x)
        with torch.autocast(DEV, dtype=torch.float16):
            y = self.ac(c, p, f, k)
        l = F.l1_loss(y.float(), m)
        self.oa.zero_grad(set_to_none=True); self.sg.scale(l).backward(); self.sg.unscale_(self.oa)
        torch.nn.utils.clip_grad_norm_(self.ac.parameters(), 1.0); self.sg.step(self.oa); self.sg.update()
        return {'mel': l}

    def gan_step(self, joint):
        c, p, f, k, x = self.D.batch(self.B, 64, self.rng)
        with torch.no_grad():
            m = self.mel(x)
        la = x.new_zeros(())
        with torch.autocast(DEV, dtype=torch.float16):
            if joint:
                h = self.B // 2
                pm = self.ac(c[:h], p[:h], f[:h], k[:h]).float()
                la = F.l1_loss(pm, m[:h])
                m = torch.cat([pm, m[h:]])
            y = self.vo(m, f)
            dr, dg = self.cr(x), self.cr(y.detach())
            ld = sum(((1 - r.float()) ** 2).mean() + (g.float() ** 2).mean() for (r, _), (g, _) in zip(dr, dg)) / len(dr)
        self.oc.zero_grad(set_to_none=True); self.sc.scale(ld).backward(); self.sc.step(self.oc); self.sc.update()
        with torch.autocast(DEV, dtype=torch.float16):
            for q in self.cr.parameters(): q.requires_grad_(False)
            with torch.no_grad():
                dr = self.cr(x)
            dg = self.cr(y)
            for q in self.cr.parameters(): q.requires_grad_(True)
            adv = sum(((1 - g.float()) ** 2).mean() for g, _ in dg) / len(dg)
            fm = sum(F.l1_loss(b.float(), a.float()) for (_, r), (_, g) in zip(dr, dg) for a, b in zip(r, g)) / len(dg)
        lm = self.ml(y, x)
        l = 15 * lm + adv + 2 * fm + 5 * la
        opts = [self.ov] + ([self.oa] if joint else [])
        for o in opts: o.zero_grad(set_to_none=True)
        self.sg.scale(l).backward()
        for o in opts:
            self.sg.unscale_(o)
            torch.nn.utils.clip_grad_norm_([q for g in o.param_groups for q in g['params']], 10.0)
            self.sg.step(o)
        self.sg.update()
        return {'mel': lm, 'adv': adv, 'fm': fm, 'critic': ld, **({'acoustic': la} if joint else {})}

    @torch.no_grad()
    def held(self, n=24):
        """Mean log-mel error on held-out lines: the acoustic half's mel, the vocoder on real mels, and the two together."""
        r = []
        for l in self.D.held[::max(1, len(self.D.held) // n)][:n]:
            c, p, f, k, x = self.D.line(l)
            m = self.mel(x); pm = self.ac(c, p, f, k)
            r.append([F.l1_loss(pm, m).item(), self.ml(self.vo(m, f), x).item(), self.ml(self.vo(pm, f), x).item()])
        a, v, b = np.mean(r, 0)
        return f'held out: acoustic {a:.3f}, vocoder {v:.3f}, both {b:.3f}'

    @torch.no_grad()
    def samples(self, tag):
        for l in self.D.held[3::max(1, len(self.D.held) // 4)][:4]:
            c, p, f, k, x = self.D.line(l)
            for w, y in (('real', x), ('ceiling', self.vo(self.mel(x), f)), ('neural', self.vo(self.ac(c, p, f, k), f))):
                q = self.out / 'samples' / (f'{l[4]}-real.wav' if w == 'real' else f'{l[4]}-{tag}-{w}.wav')
                if w != 'real' or not q.exists():
                    sf.write(q, (y[0] / y.abs().max().clamp(min=1e-3) * 0.8).cpu().numpy(), SR)

    def train(self, stage, minutes, save):
        step = {'acoustic': self.acoustic_step, 'vocoder': lambda: self.gan_step(False), 'joint': lambda: self.gan_step(True)}[stage]
        self.say(f'{stage}: {minutes:.0f} min from step {self.steps[stage]}; {self.held()}')
        base = {'acoustic': 5e-4, 'vocoder': 3e-4, 'joint': 1.5e-4}[stage]
        t0 = tl = ts = time.time(); n0 = nl = self.steps[stage]; first = None
        try:
            while time.time() - t0 < minutes * 60:
                u = (time.time() - t0) / (minutes * 60)                    # cosine down to a tenth over this call
                lr = float(base * (0.1 + 0.9 * 0.5 * (1 + np.cos(np.pi * u))) * min(1, (self.steps[stage] + 1) / 500))
                for o in (self.oa, self.ov, self.oc):
                    for g in o.param_groups: g['lr'] = lr
                r = step(); self.steps[stage] += 1; now = time.time()
                if self.steps[stage] == n0 + 20:
                    if DEV == 'cuda': torch.cuda.synchronize()
                    first = (time.time(), n0 + 20)                         # steps a second, warm-up left out
                if now - tl > 20:
                    v = {k: float(x) for k, x in r.items()}
                    if not all(np.isfinite(list(v.values()))): raise SystemExit(f'loss went bad at {self.steps[stage]}: {v}')
                    self.say(f"{stage} {self.steps[stage]:7d}  {(self.steps[stage] - nl) / (now - tl):5.1f} steps/s  " + '  '.join(f'{k} {x:.3f}' for k, x in v.items()))
                    tl, nl = now, self.steps[stage]
                if now - ts > save * 60:
                    self.save(); self.samples(f'{stage}-{self.steps[stage]:07d}'); self.say(self.held()); ts = time.time()
        except KeyboardInterrupt:
            self.say('stopped by hand'); self.save(); raise SystemExit
        if DEV == 'cuda': torch.cuda.synchronize()
        rate = (self.steps[stage] - first[1]) / (time.time() - first[0]) if first else 0
        self.save(); self.samples(f'{stage}-{self.steps[stage]:07d}')
        mem = torch.cuda.max_memory_allocated() / 1e9 if DEV == 'cuda' else 0
        self.say(f'{stage} done: {self.steps[stage] - n0} steps, {rate:.2f} steps/s, {mem:.1f} GB on the card; {self.held()}')


def main():
    a, opt = sys.argv[1:], {}
    for flag in ('--stage', '--minutes', '--hours', '--save', '--speakers', '--batch', '--from'):
        if flag in a:
            k = a.index(flag); opt[flag] = a[k + 1]; del a[k:k + 2]
    torch.backends.cudnn.benchmark = False      # searching for faster convolutions took 5 GB more and gained 5%
    D = Data(a[0], set(opt['--speakers'].split(',')) if '--speakers' in opt else None)
    R = Run(D, a[1], int(opt.get('--batch', 32)), opt.get('--from'))
    R.say(f'{len(D.speakers)} speakers, {len(D.train)} lines, {D.hours:.1f} h to train on, {len(D.held)} held out; '
          f'acoustic {count(R.ac) / 1e6:.1f}M, vocoder {count(R.vo) / 1e6:.1f}M, critics {count(R.cr) / 1e6:.1f}M weights')
    save = float(opt.get('--save', 15))
    if '--stage' in opt:
        R.train(opt['--stage'], float(opt['--minutes']), save)
    else:
        m = float(opt.get('--hours', 8)) * 60
        for s, share in (('acoustic', 0.08), ('vocoder', 0.57), ('joint', 0.35)):
            R.train(s, m * share, save)


if __name__ == '__main__':
    main()
