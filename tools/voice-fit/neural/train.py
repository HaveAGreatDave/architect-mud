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
that much of every batch where <data dir> has others as well, and --raised 0.25 gives lines said with a raised
voice (effort.py) that much of it, whoever says them. --from <last.pt> starts a new run dir from another run's
weights: its speakers keep their places, and one it never heard starts as the average of its own.

--clear 1 marks both halves down for being rougher than the recording, in the joint and vocoder stages, and plays
some of it faster so the vocoder hears higher voices. --reach 1 has the joint stage say the game's speakers' lines
higher than they ever spoke, as a big call is, and marks them on being clear and as bright as --ref (or --from) would
have been. It needs --clear and --from.

Lines 001 to 024 of every VCTK speaker (Stella and the rainbow passage) are held out, so no
speaker reads a test sentence in training, and the first 3 of everybody else's. `raised` is line 5001 of
each speaker raised.py found, the one they raised their voice most in. They're scored apart, and VCTK's
score compares from one run to the next. After `raised`, the same lines with their effort read as 0: how much
worse that is, is how much the network has learned to use it.

The speech is read from <data dir>/flat, written from the .npz files the first time, so a run's
memory doesn't grow with the hours. Run it through ../cap.py to keep it off half the CPU.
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
from effort import balance, effort, VOWELS
from model import Acoustic, Vocoder, Critics, Fine, Mel, MelLoss, SR, HOP, count, grow, unlike

DEV = 'cuda' if torch.cuda.is_available() else 'cpu'
HELD, HELD_BOOKS, HELD_RAISED = 24, 3, 5001
RAISED = 0.6, 2.5       # effort.py units, and semitones over the speaker's middle: a second of both at once is a raised voice


def flat(d, files):
    """Every speaker's arrays end to end in .npy files, a speaker in memory at a time. Built once. A speaker with
    lines in two files (l19.npz, l19-r.npz) has both together, since effort is against the middle of all of them."""
    f = d / 'flat'; idx = f / 'index.json'
    want = [[p.stem, p.stat().st_size, int(p.stat().st_mtime)] for p in files]
    if idx.exists() and json.loads(idx.read_text())['files'] == want:
        return f, json.loads(idx.read_text())['speakers']
    f.mkdir(exist_ok=True); idx.unlink(missing_ok=True)
    n = 0; who = {}
    for p in files:
        with np.load(p) as z: n += int(z['frames'].sum())
        who.setdefault(p.stem.split('-')[0], []).append(p)
    mk = lambda k, t, shape: np.lib.format.open_memmap(f / f'{k}.npy', 'w+', t, shape)
    A, C, P, F0 = mk('audio', np.int16, (n * HOP,)), None, mk('phone', np.int16, (n,)), mk('f0', np.float32, (n,))
    E = mk('effort', np.float32, (n,))
    at, S = 0, []
    for name, ps in who.items():
        a0, L = at, []
        for p in ps:
            with np.load(p) as z:
                c = cond(z['tracks'], z['aux']).astype(np.float32); m = len(c)
                if C is None: C = mk('cond', np.float32, (n, c.shape[1]))
                A[at * HOP:(at + m) * HOP] = z['audio']; C[at:at + m] = c; P[at:at + m] = z['phone']; F0[at:at + m] = z['f0']
                L += [[at + int(s), int(k), str(l)] for s, k, l in zip(z['start'], z['frames'], z['name'])]
            at += m
        E[a0:at] = effort(balance(A[a0 * HOP:at * HOP]), np.asarray(P[a0:at]), [(s - a0, k) for s, k, _ in L], plain := [int(l.split('_')[1]) < HELD_RAISED for *_, l in L])
        calm = [F0[s:s + k] for (s, k, _), q in zip(L, plain) if q or sum(plain) < 10]
        S.append({'name': name, 'f0med': float(np.median(np.concatenate(calm))), 'lines': L})
    for x in (A, C, P, F0, E): x.flush()
    idx.write_text(json.dumps({'files': want, 'speakers': S}))
    return f, S


class Data:
    """Every line end to end on disk; a batch is a set of random crops, read and moved to the card."""
    def __init__(self, d, only=None, share=None, raised=None):
        d = Path(d)
        f, S = flat(d, sorted(p for p in d.glob('[plg]*.npz') if not p.name.endswith('.tmp.npz')))
        # VCTK first, so its held-out lines are the same ones in every run
        S = sorted((s for s in S if not only or s['name'] in only), key=lambda s: (s['name'][0] != 'p', s['name']))
        self.audio, self.cond, self.phone, self.f0, self.eff = (np.load(f / f'{k}.npy', mmap_mode='r') for k in ('audio', 'cond', 'phone', 'f0', 'effort'))
        self.speakers, self.f0med = [s['name'] for s in S], {s['name']: s['f0med'] for s in S}
        def held(name):
            i = int(name.split('_')[1])
            return 'held out' if name[0] == 'p' and i <= HELD else 'raised' if i == HELD_RAISED else 'books' if name[0] != 'p' and i <= HELD_BOOKS else None
        L = [(at, n, k, held(name), name) for k, s in enumerate(S) for at, n, name in s['lines']]
        self.train = [l for l in L if not l[3]]
        self.held = {g: [l for l in L if l[3] == g] for g in ('held out', 'books', 'raised') if any(l[3] == g for l in L)}
        self.st, self.n, self.k = (np.array([l[i] for l in self.train]) for i in (0, 1, 2))
        self.hours = self.n.sum() / 360000
        v = np.array([l[4][0] == 'p' for l in self.train]); self.w = self.n.astype(float)
        if share and v.any() and not v.all():
            self.w[v] *= share / self.w[v].sum(); self.w[~v] *= (1 - share) / self.w[~v].sum()
        med = np.array([self.f0med[s] for s in self.speakers])[self.k]
        def hot(s, n, m):
            k = min(100, n); run = lambda v: np.convolve(v, np.ones(k) / k, 'valid')
            return ((run(self.eff[s:s + n]) > RAISED[0]) & (run(12 * np.log2(self.f0[s:s + n] / m)) > RAISED[1])).any()
        h = self.hot = np.array([hot(*x) for x in zip(self.st, self.n, med)]); self.w /= self.w.sum()
        if raised and h.any() and self.w[h].sum() < raised:
            self.w[h] *= raised / self.w[h].sum(); self.w[~h] *= (1 - raised) / self.w[~h].sum()

    def batch(self, B, T, rng, among=None):
        ok = np.flatnonzero(self.n > T + 1) if among is None else among[self.n[among] > T + 1]
        i = rng.choice(ok, B, p=self.w[ok] / self.w[ok].sum())
        s = self.st[i] + (rng.random(B) * (self.n[i] - T - 1)).astype(int)
        cut = lambda x, a, n: torch.from_numpy(np.stack([x[j:j + n] for j in a])).to(DEV)
        return (cut(self.cond, s, T + 1), cut(self.phone, s, T + 1).long(), cut(self.f0, s, T + 1), torch.from_numpy(self.k[i]).to(DEV),
                cut(self.audio, s * HOP, T * HOP).float() / 32768, cut(self.eff, s, T + 1))

    def line(self, l):
        s, n, k = l[:3]
        T = lambda x, a, b: torch.from_numpy(np.array(x[a:b]))[None].to(DEV)
        return (T(self.cond, s, s + n), T(self.phone, s, s + n).long(), T(self.f0, s, s + n),
                torch.tensor([k], device=DEV), T(self.audio, s * HOP, (s + n - 1) * HOP).float() / 32768, T(self.eff, s, s + n))


class Run:
    def __init__(self, data, out, batch, start=None, clear=0, reach=0, ref=None):
        self.D, self.out, self.B = data, Path(out), batch
        self.clear, self.reach, self.goal = clear, reach, None
        self.vowel = torch.from_numpy(VOWELS).to(DEV); self.fine = Fine().to(DEV)
        self.ours = np.flatnonzero([data.speakers[k][0] == 'p' for k in data.k])
        (self.out / 'samples').mkdir(parents=True, exist_ok=True)
        self.ac, self.vo, self.cr = Acoustic(len(data.speakers)).to(DEV), Vocoder().to(DEV), Critics().to(DEV)
        self.mel, self.ml = Mel().to(DEV), MelLoss().to(DEV)
        c = torch.from_numpy(data.cond[::max(1, len(data.cond) // 200000)].copy())
        self.ac.mean.copy_(c.mean(0)); self.ac.std.copy_(c.std(0).clamp(min=1e-3))
        self.steps = {'acoustic': 0, 'vocoder': 0, 'joint': 0}
        self.rng = np.random.default_rng(); self.old = None; self.log = open(self.out / 'log.txt', 'a')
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

        if reach:                                      # what it said before this run, for `high` to keep the shape of
            c = torch.load(ref or start, map_location=DEV, weights_only=True); w, had = c['ac']['spk.weight'], {s: i for i, s in enumerate(c['speakers'])}
            self.old = Acoustic(len(data.speakers)).to(DEV).eval().requires_grad_(False)
            self.old.load_state_dict({**grow(c['ac']), 'spk.weight': torch.stack([w[had[s]] if s in had else w.mean(0) for s in data.speakers])})

    def say(self, s):
        print(s, flush=True); self.log.write(s + '\n'); self.log.flush()

    def save(self):
        t = self.out / 'last.tmp'
        torch.save({**{k: m.state_dict() for k, m in self.parts.items()}, 'steps': self.steps, 'speakers': self.D.speakers, 'f0med': self.D.f0med}, t)
        t.replace(self.out / 'last.pt')

    def acoustic_step(self):
        c, p, f, k, x, e = self.D.batch(self.B * 2, 200, self.rng)
        with torch.no_grad():
            m = self.mel(x)
        with torch.autocast(DEV, dtype=torch.float16):
            y = self.ac(c, p, f, k, e)
        l = F.l1_loss(y.float(), m)
        self.oa.zero_grad(set_to_none=True); self.sg.scale(l).backward(); self.sg.unscale_(self.oa)
        torch.nn.utils.clip_grad_norm_(self.ac.parameters(), 1.0); self.sg.step(self.oa); self.sg.update()
        return {'mel': l}

    def gan_step(self, joint):
        c, p, f, k, x, e = self.D.batch(self.B, 64, self.rng)
        with torch.no_grad():
            m = self.mel(x)
            if self.clear: x, m, f, p = self.faster(x, m, f, p)
        la = x.new_zeros(())
        with torch.autocast(DEV, dtype=torch.float16):
            if joint:
                h = self.B // 2
                pm = self.ac(c[:h], p[:h], f[:h], k[:h], e[:h]).float()
                la = F.l1_loss(pm, m[:h])
                m = torch.cat([pm, m[h:]])
            y = self.vo(m, f)
        high = self.high() if joint and self.reach else None
        with torch.autocast(DEV, dtype=torch.float16):
            dr, dg = self.cr(x), self.cr((torch.cat([y, high[0]]) if high else y).detach())
            ld = sum(((1 - r.float()) ** 2).mean() + (g.float() ** 2).mean() for (r, _), (g, _) in zip(dr, dg)) / len(dr)
        self.oc.zero_grad(set_to_none=True); self.sc.scale(ld).backward(); self.sc.step(self.oc); self.sc.update()
        with torch.autocast(DEV, dtype=torch.float16):
            for q in self.cr.parameters(): q.requires_grad_(False)
            with torch.no_grad():
                dr = self.cr(x)
            dg = self.cr(torch.cat([y, high[0]]) if high else y)
            for q in self.cr.parameters(): q.requires_grad_(True)
            adv = sum(((1 - g.float()) ** 2).mean() for g, _ in dg) / len(dg)
            fm = sum(F.l1_loss(b.float(), a.float()) for (_, r), (_, g) in zip(dr, dg) for a, b in zip(r, (q[:len(x)] for q in g))) / len(dg)
        lm = self.ml(y, x)
        l = 15 * lm + adv + 2 * fm + 5 * la; more = {}
        if self.clear:
            v = self.voiced(x, p); a, b = unlike(x, f), unlike(y, f); w = v.sum().clamp(min=1)
            lr = ((F.relu(b - a) + 0.6 * F.relu(a - b)) * v).sum() / w / 3       # clearer than the person counts too, or it learns to buzz
            lf = self.fine(y, x)
            goal = ((a * v).sum((0, 2)) / w).detach(); self.goal = goal if self.goal is None else 0.99 * self.goal + 0.01 * goal
            l = l + self.clear * (3 * lr + 3 * lf); more = {'rough': lr, 'fine': lf}
        if high:
            z, zf, zp, keep = high; v = self.voiced(z, zp)
            lh = (F.relu(unlike(z, zf) - self.goal[None, :, None]) * v).sum() / v.sum().clamp(min=1) / 3
            l = l + self.reach * (7 * lh + 8 * keep); more.update(high=lh, keep=keep)
        opts = [self.ov] + ([self.oa] if joint else [])
        for o in opts: o.zero_grad(set_to_none=True)
        self.sg.scale(l).backward()
        for o in opts:
            self.sg.unscale_(o)
            torch.nn.utils.clip_grad_norm_([q for g in o.param_groups for q in g['params']], 10.0)
            self.sg.step(o)
        self.sg.update()
        return {'mel': lm, 'adv': adv, 'fm': fm, 'critic': ld, **({'acoustic': la} if joint else {}), **more}

    def voiced(self, x, p):
        """The frames `unlike` is asked about, (B, 1, T): vowels, not the quiet ends of them."""
        T = x.shape[1] // HOP; e = x[:, :T * HOP].detach().float().reshape(len(x), T, HOP).square().mean(2)
        ok = self.vowel[p[:, :T]] & (e > 0.05 * e.amax(1, keepdim=True)) & (e > 1e-5); ok[:, -3:] = False      # the end has no next cycle
        return ok[:, None].float()

    def faster(self, x, m, f, p):
        """A quarter of the batch, off the end of it where the mel is the recording's own, played up to 8 semitones faster:
        higher voices for the vocoder than its speakers have. The crop is said again from its start to fill the room."""
        n = self.B // 4; k = 2 ** (self.rng.uniform(1, 8) / 12); N = x.shape[1]; T = f.shape[1]; L = int(N / k) // HOP * HOP; j = L // HOP
        X = torch.fft.rfft(x[-n:].float()); y = torch.fft.irfft(X[:, :L // 2 + 1], L) * L / N; r = N // L + 1
        g = F.interpolate(f[-n:, None], size=j, mode='linear', align_corners=False)[:, 0] * (N / L)
        q = p[-n:].gather(1, (torch.arange(j, device=x.device) * (N / L)).long().clamp(max=T - 1)[None].expand(n, -1))
        x = torch.cat([x[:-n], y.repeat(1, r)[:, :N]]); f = torch.cat([f[:-n], g.repeat(1, r + 1)[:, :T]]); p = torch.cat([p[:-n], q.repeat(1, r + 1)[:, :T]])
        return x, torch.cat([m[:-n], self.mel(x[-n:])]), f, p

    def high(self):
        """The game's speakers put 2 to 11 semitones over their own pitch, where none of them was recorded: nothing to
        copy, so it's marked on being as clear as real speech, on the critics, and on keeping the shape of its spectrum."""
        n = self.B // 4; c, p, f, k, _, e = self.D.batch(n, 64, self.rng, self.ours)
        up = torch.from_numpy(self.rng.uniform(2, 11, (n, 1))).float().to(DEV); g = f * 2 ** (up / 12)
        e = (e + up / 5).clamp(max=2.2)
        with torch.autocast(DEV, dtype=torch.float16):
            m = self.ac(c, p, g, k, e).float()
            with torch.no_grad(): o = self.old(c, p, f, k, e).float()
            z = self.vo(m, g)
        # its harmonics blurred away, and how loud it is in each stretch of the spectrum: the second is what stops
        # it going dull, which is the easy way to be smooth. In the sound as well as in the plan for it.
        s = lambda q: F.avg_pool1d(F.avg_pool1d(q.transpose(1, 2), 9, 1, 4, count_include_pad=False), 9, 1, 4, count_include_pad=False)
        def wide(q): return F.avg_pool1d(torch.stack([torch.logsumexp(2 * q[:, a:b], 1) / 2 for a, b in ((3, 31), (31, 51), (51, 73), (73, 100))], 1), 9, 1, 4, count_include_pad=False)
        with torch.no_grad(): so, wo = s(o), wide(o)
        return z, g, p, sum(F.l1_loss(s(q), so) + F.l1_loss(wide(q), wo) for q in (m, self.mel(z)[:, :, :m.shape[2]])) / 2

    @torch.no_grad()
    def held(self, n=24):
        """Mean log-mel error on held-out lines: the acoustic half's mel, the vocoder on real mels, and the two together."""
        out = []
        for name, L in self.D.held.items():
            r = []
            for l in L[::max(1, len(L) // n)][:n]:
                c, p, f, k, x, e = self.D.line(l)
                m = self.mel(x); pm = self.ac(c, p, f, k, e)
                r.append([F.l1_loss(pm, m).item(), self.ml(self.vo(m, f), x).item(), self.ml(self.vo(pm, f), x).item(), F.l1_loss(self.ac(c, p, f, k), m).item()])
            a, v, b, z = np.mean(r, 0)
            out.append(f'{name}: acoustic {a:.3f}, vocoder {v:.3f}, both {b:.3f}' + (f', effort read as 0 {z:.3f}' if name == 'raised' else ''))
        return '; '.join(out)

    @torch.no_grad()
    def samples(self, tag):
        for l in [l for H in (self.D.held.get('held out', []), self.D.held.get('raised', [])) for l in H[3::max(1, len(H) // 4)][:4]]:
            c, p, f, k, x, e = self.D.line(l)
            for w, y in (('real', x), ('ceiling', self.vo(self.mel(x), f)), ('neural', self.vo(self.ac(c, p, f, k, e), f))):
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
    for flag in ('--stage', '--minutes', '--hours', '--save', '--speakers', '--batch', '--from', '--share', '--raised', '--clear', '--reach', '--ref'):
        if flag in a:
            k = a.index(flag); opt[flag] = a[k + 1]; del a[k:k + 2]
    torch.backends.cudnn.benchmark = False      # searching for faster convolutions took 5 GB more and gained 5%
    D = Data(a[0], set(opt['--speakers'].split(',')) if '--speakers' in opt else None, float(opt.get('--share', 0)), float(opt.get('--raised', 0)))
    R = Run(D, a[1], int(opt.get('--batch', 32)), opt.get('--from'), float(opt.get('--clear', 0)), float(opt.get('--reach', 0)), opt.get('--ref'))
    R.say(f'{len(D.speakers)} speakers, {len(D.train)} lines, {D.hours:.1f} h to train on, {sum(map(len, D.held.values()))} held out; '
          f'{D.n[D.hot].sum() / 360000:.2f} h of it raised, {100 * D.w[D.hot].sum():.0f}% of a batch; '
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
