"""train.py: trains the neural voice stage (tools/voice-fit/neural/README.md).

  <venv python> tools/voice-fit/neural/train.py <data dir> <run dir> --stage acoustic|vocoder|joint --minutes N
  <venv python> tools/voice-fit/neural/train.py <data dir> <run dir> --hours 8          all three, in turn

  acoustic   ORACLE's tracks -> the recording's mel. Quick.
  vocoder    the recording's mel -> the recording. The long one.
  joint      both together: the vocoder learns to sharpen the acoustic half's mel. Half of each
             batch stays on real mels, so the ceiling test still means something.

Carries on from <run dir>/last.pt if it's there, saves there every --save minutes (default 15)
and writes samples to <run dir>/samples beside it. Ctrl-C saves first. --speakers a,b trains on
those only. --batch N for a smaller card. --share 0.5 gives VCTK's speakers, the ones the game casts,
that much of every batch where <data dir> has LibriTTS's as well. --from <last.pt> starts a new run dir from another run's
weights: its speakers keep their places, and one it never heard starts as the average of its own.

Lines 001 to 024 of every VCTK speaker (Stella and the rainbow passage) are held out, so no
speaker reads a test sentence in training, and the first 3 of every LibriTTS reader. The two are
scored apart, and VCTK's score compares from one run to the next.

The speech is read from <data dir>/flat, written from the .npz files the first time, so a run's
memory doesn't grow with the hours. Run it through ../cap.py to keep it off half the CPU.
"""
import json, sys, time
from itertools import groupby
from pathlib import Path
import numpy as np
import soundfile as sf
import torch
import torch.nn.functional as F
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from feats import cond
from model import Acoustic, Vocoder, Critics, Mel, MelLoss, SR, HOP, count, grow

DEV = 'cuda' if torch.cuda.is_available() else 'cpu'
HELD, HELD_BOOKS = 24, 3


def flat(d, files):
    """Every speaker's arrays end to end in four .npy files, a speaker in memory at a time. Built once."""
    f = d / 'flat'; idx = f / 'index.json'
    want = [[p.stem, p.stat().st_size, int(p.stat().st_mtime)] for p in files]
    if idx.exists() and json.loads(idx.read_text())['files'] == want:
        return f, json.loads(idx.read_text())['speakers']
    f.mkdir(exist_ok=True); idx.unlink(missing_ok=True)
    n = 0
    for p in files:
        with np.load(p) as z: n += int(z['frames'].sum())
    mk = lambda k, t, shape: np.lib.format.open_memmap(f / f'{k}.npy', 'w+', t, shape)
    A, C, P, F0 = mk('audio', np.int16, (n * HOP,)), None, mk('phone', np.int16, (n,)), mk('f0', np.float32, (n,))
    at, S = 0, []
    for p in files:
        with np.load(p) as z:
            c = cond(z['tracks'], z['aux']).astype(np.float32); m = len(c)
            if C is None: C = mk('cond', np.float32, (n, c.shape[1]))
            A[at * HOP:(at + m) * HOP] = z['audio']; C[at:at + m] = c; P[at:at + m] = z['phone']; F0[at:at + m] = z['f0']
            S.append({'name': p.stem, 'f0med': float(z['f0med']), 'lines': [[at + int(s), int(k), str(l)] for s, k, l in zip(z['start'], z['frames'], z['name'])]})
        at += m
    for x in (A, C, P, F0): x.flush()
    idx.write_text(json.dumps({'files': want, 'speakers': S}))
    return f, S


class Data:
    """Every line end to end on disk; a batch is a set of random crops, read and moved to the card."""
    def __init__(self, d, only=None, share=None):
        d = Path(d)
        f, S = flat(d, sorted(p for p in d.glob('[pl]*.npz') if not p.name.endswith('.tmp.npz')))
        # VCTK first, so its held-out lines are the same ones in every run
        S = sorted((s for s in S if not only or s['name'] in only), key=lambda s: (s['name'][0] != 'p', s['name']))
        self.audio, self.cond, self.phone, self.f0 = (np.load(f / f'{k}.npy', mmap_mode='r') for k in ('audio', 'cond', 'phone', 'f0'))
        self.speakers, self.f0med = [s['name'] for s in S], {s['name']: s['f0med'] for s in S}
        L = [(at, n, k, int(name.split('_')[1]) <= (HELD if name[0] == 'p' else HELD_BOOKS), name) for k, s in enumerate(S) for at, n, name in s['lines']]
        self.train = [l for l in L if not l[3]]
        self.held = {k: list(g) for k, g in groupby((l for l in L if l[3]), key=lambda l: 'held out' if l[4][0] == 'p' else 'books')}
        self.st, self.n, self.k = (np.array([l[i] for l in self.train]) for i in (0, 1, 2))
        self.hours = self.n.sum() / 360000
        v = np.array([l[4][0] == 'p' for l in self.train]); self.w = self.n.astype(float)
        if share and v.any() and not v.all():
            self.w[v] *= share / self.w[v].sum(); self.w[~v] *= (1 - share) / self.w[~v].sum()

    def batch(self, B, T, rng):
        ok = np.flatnonzero(self.n > T + 1)
        i = rng.choice(ok, B, p=self.w[ok] / self.w[ok].sum())
        s = self.st[i] + (rng.random(B) * (self.n[i] - T - 1)).astype(int)
        cut = lambda x, a, n: torch.from_numpy(np.stack([x[j:j + n] for j in a])).to(DEV)
        return (cut(self.cond, s, T + 1), cut(self.phone, s, T + 1).long(), cut(self.f0, s, T + 1), torch.from_numpy(self.k[i]).to(DEV),
                cut(self.audio, s * HOP, T * HOP).float() / 32768)

    def line(self, l):
        s, n, k = l[:3]
        T = lambda x, a, b: torch.from_numpy(np.array(x[a:b]))[None].to(DEV)
        return (T(self.cond, s, s + n), T(self.phone, s, s + n).long(), T(self.f0, s, s + n),
                torch.tensor([k], device=DEV), T(self.audio, s * HOP, (s + n - 1) * HOP).float() / 32768)


class Run:
    def __init__(self, data, out, batch, start=None):
        self.D, self.out, self.B = data, Path(out), batch
        (self.out / 'samples').mkdir(parents=True, exist_ok=True)
        self.ac, self.vo, self.cr = Acoustic(len(data.speakers)).to(DEV), Vocoder().to(DEV), Critics().to(DEV)
        self.mel, self.ml = Mel().to(DEV), MelLoss().to(DEV)
        c = torch.from_numpy(data.cond[::max(1, len(data.cond) // 200000)].copy())
        self.ac.mean.copy_(c.mean(0)); self.ac.std.copy_(c.std(0).clamp(min=1e-3))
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
            c['ac'] = {**grow(c['ac']), 'spk.weight': torch.stack([w[had[s]] if s in had else w.mean(0) for s in data.speakers])}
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
        out = []
        for name, L in self.D.held.items():
            r = []
            for l in L[::max(1, len(L) // n)][:n]:
                c, p, f, k, x = self.D.line(l)
                m = self.mel(x); pm = self.ac(c, p, f, k)
                r.append([F.l1_loss(pm, m).item(), self.ml(self.vo(m, f), x).item(), self.ml(self.vo(pm, f), x).item()])
            a, v, b = np.mean(r, 0)
            out.append(f'{name}: acoustic {a:.3f}, vocoder {v:.3f}, both {b:.3f}')
        return '; '.join(out)

    @torch.no_grad()
    def samples(self, tag):
        H = next(iter(self.D.held.values()))
        for l in H[3::max(1, len(H) // 4)][:4]:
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
    for flag in ('--stage', '--minutes', '--hours', '--save', '--speakers', '--batch', '--from', '--share'):
        if flag in a:
            k = a.index(flag); opt[flag] = a[k + 1]; del a[k:k + 2]
    torch.backends.cudnn.benchmark = False      # searching for faster convolutions took 5 GB more and gained 5%
    D = Data(a[0], set(opt['--speakers'].split(',')) if '--speakers' in opt else None, float(opt.get('--share', 0)))
    R = Run(D, a[1], int(opt.get('--batch', 32)), opt.get('--from'))
    R.say(f'{len(D.speakers)} speakers, {len(D.train)} lines, {D.hours:.1f} h to train on, {sum(map(len, D.held.values()))} held out; '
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
