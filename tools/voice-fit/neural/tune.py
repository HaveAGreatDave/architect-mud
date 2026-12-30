"""tune.py: how long each sound of a line is and where its pitch goes, learned from people.

  <venv python> tools/voice-fit/neural/tune.py prep  <vctk>/neural/data5 <out dir> <vctk> <libritts> <raised100> <raised360>
  <venv python> tools/voice-fit/neural/tune.py train <out dir> <run dir> --minutes 60
  <venv python> tools/voice-fit/neural/tune.py test  <out dir> <run dir>
  <venv python> tools/voice-fit/neural/tune.py say   <run dir> <plans.json> <said.json> [--calm 0.7] [--seed 1]

SIBYL sounds like a person on a person's pitch and timing and like a machine on ORACLE's (web/ladder.mjs). This reads
ORACLE's plan, a row a sound: which it is, its accent, its rule length and rule pitch (tune-plan.mjs), and who's
speaking. It gives back a length and a pitch at three points for each.

It's a flow (Lipman et al. 2023): it starts from noise and is walked to one reading of the line in a few steps. A
network trained to be right on average reads every line the same flat way, since people don't agree on how to say one.
--calm is how much noise it starts from: 1 is as varied as people, 0 the plainest.

It's SIBYL's own ConvNeXt blocks, over sounds in place of frames, so client/shared/sibyl/kernel.js can run it. Four
numbers about the whole line can be given or left out: its pace against ORACLE's, how far its pitch is over the
speaker's middle, how much it moves, and effort.

prep reads the recordings' alignment (MFA) and pitch (<data5>/flat), so nothing is measured again. Lines held out of
SIBYL are held out here.
"""
import json, math, subprocess, sys, time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
import numpy as np
HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
sys.path[:0] = [str(HERE), str(HERE.parent / 'ddsp')]
from feats import PHONES, PHONE_IX

COLS, D, LAYERS = 7, 256, (1, 2, 4, 8, 2, 1)
MARK = np.array([p.startswith('_') for p in PHONES])
VOICED = np.array([p[:2] in ('IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OY', 'OW', 'AW', 'LO') or p in ('M', 'N', 'NG', 'L', 'R', 'W', 'Y') for p in PHONES])
VOWEL = VOICED & ~np.array([p in ('M', 'N', 'NG', 'L', 'R', 'W', 'Y') for p in PHONES])
LONG = 1.07                      # a calm draw leans to a sound's typical length, and people's have a long tail: at 0.7 it's 7% short of held-out speakers
FLOOR, ST = 0.01, 3.0            # s added to a length before its log, since a gap can be none; semitones a unit
to_len, from_len = lambda d: np.log(d + FLOOR) + 2.6, lambda y: np.maximum(0, np.exp(y - 2.6) - FLOOR)


# ── the data ──
def export(roots, flat, out):
    """ORACLE's plan for every line that's in flat, in the voice it plans the speaker's lines in."""
    from prep import speakers
    have, jobs = {n for s in flat for _, _, n in s['lines']}, {}
    for r in roots:
        who = speakers(r)
        for l in json.loads((r / 'mfa/lines.json').read_text(encoding='utf-8')):
            s = l['name'].split('_')[0]
            if l['name'] in have and s in who: jobs.setdefault(who[s], []).append({'name': l['name'], 'text': l['text']})
    J = []
    for (sex, accent), L in jobs.items():
        v = json.loads((ROOT / 'data/voice' / f"natural-{'male' if sex == 'M' else 'female'}.json").read_text(encoding='utf-8'))['voice']
        if accent: v['accent'] = accent
        J.append({'voice': v, 'lines': L})
    (out / 'jobs.json').write_text(json.dumps({'phones': PHONES, 'jobs': J}), encoding='utf-8')
    P = [subprocess.Popen(['node', str(HERE / 'tune-plan.mjs'), str(out / 'jobs.json'), str(out / f'part{k}'), str(k), '4'], cwd=ROOT) for k in range(4)]
    if any([p.wait() for p in P]): raise SystemExit('an export failed')
    (out / 'plans.f32').write_bytes(b''.join((out / f'part{k}.f32').read_bytes() for k in range(4)))
    (out / 'plans.json').write_text(json.dumps([l for k in range(4) for l in json.loads((out / f'part{k}.json').read_text())]))
    for k in range(4): (out / f'part{k}.f32').unlink(); (out / f'part{k}.json').unlink()


_F = {}
def aligned(job):
    """[(name, seconds a sound, pitch at three points)] for some lines, None where ORACLE and the aligner disagree."""
    import vctk as V
    flat, table, part = job
    if not _F: _F['f0'] = np.load(Path(flat) / 'f0.npy', mmap_mode='r')
    from scipy.signal import medfilt
    out = []
    for name, codes, tg, at, k, med in part:
        trace = [{'p': c} for c in codes.split(' ')]; tg = V.textgrid_phones(tg)
        ph = quick(trace, tg, table) or V.timing(trace, tg, table)[0]
        if not ph: out.append(None); continue
        s = np.array([p['start'] for p in ph] + [ph[-1]['end'] + 0.15]) - ph[0]['start']; s = np.maximum.accumulate(s)      # as data.item lays them
        f = medfilt(12 * np.log2(np.asarray(_F['f0'][at:at + k], np.float64) / med), 3) if k > 4 else np.zeros(k)
        t = s[:-1, None] + np.diff(s)[:, None] * np.array([1, 3, 5]) / 6
        out.append((np.diff(s).astype(np.float32), np.interp(t, np.arange(k) * 0.01, f).astype(np.float32)))
    return out


def quick(trace, tg, table):
    """vctk.timing for a line whose sounds are the aligner's one for one, which is most: no table to fill."""
    P = [(l.rstrip('012'), s, e) for l, s, e in tg if l not in ('', 'sil', 'sp', 'spn')]; real = [i for i, t in enumerate(trace) if t['p'][0] != '_']
    if len(P) != len(real) or any(table.get(trace[i]['p']) != q[0] for i, q in zip(real, P)): return None
    out = [None] * len(trace)
    for i, (_, s, e) in zip(real, P): out[i] = {'start': s, 'end': e}
    e = P[0][1]
    for i, o in enumerate(out):
        if o: e = o['end']; continue
        n = next((q['start'] for q in out[i + 1:] if q), e); out[i] = {'start': e, 'end': max(e, n)}
    return out


def prep(data, out, *roots):
    flat, out, roots, t0 = Path(data) / 'flat', Path(out), [Path(r) for r in roots], time.time(); out.mkdir(parents=True, exist_ok=True)
    S = [s for s in json.loads((flat / 'index.json').read_text())['speakers'] if s['name'][0] != 'g']      # Lombard Grid's one sentence pattern would teach it that tune
    if not (out / 'plans.json').exists(): export(roots, S, out)
    plans = json.loads((out / 'plans.json').read_text()); X = np.fromfile(out / 'plans.f32', np.float32).reshape(-1, COLS)
    print(f'{len(plans)} plans, {len(X)} sounds, {time.time() - t0:.0f} s', flush=True)
    where = {n: (a, k, i) for i, s in enumerate(S) for a, k, n in s['lines']}; tgs = {}
    for r in roots:
        for l in json.loads((r / 'mfa/lines.json').read_text(encoding='utf-8')): tgs.setdefault(l['name'], str(r / 'mfa/aligned' / l['name'].split('_')[0] / f"{l['name']}.TextGrid"))
    table = json.loads((roots[0] / 'mfa/phone-table.json').read_text()); at = np.r_[0, np.cumsum([p[1] for p in plans])]
    jobs = [(str(flat), table, [(n, c, tgs[n], where[n][0], where[n][1], S[where[n][2]]['f0med']) for n, _, c in plans[i:i + 400]]) for i in range(0, len(plans), 400)]
    from prep import low
    with ProcessPoolExecutor(4, initializer=low) as ex: got = [r for part in ex.map(aligned, jobs) for r in part]
    eff = np.load(flat / 'effort.npy', mmap_mode='r'); rows, tgt, L = [], [], []; n = 0; bad = 0
    for i, ((name, m, _), g) in enumerate(zip(plans, got)):
        if g is None or len(g[0]) != m or m < 4: bad += 1; continue
        a, k, s = where[name]; x = X[at[i]:at[i + 1]]; real = ~MARK[x[:, 0].astype(int)]; v = VOWEL[x[:, 0].astype(int)]
        if not v.any() or g[0][:-1].max() > 2.5: bad += 1; continue
        # pace, height, movement, effort
        whole = (math.log(g[0][real].sum() / x[real, 3].sum()), float(g[1][v].mean()) / ST, math.log(g[1][v].std() / ST + 0.1), float(np.mean(eff[a:a + k])))
        rows.append(x); tgt.append(np.column_stack(g)); L.append((n, m, s, *whole, name)); n += m
    np.savez(out / 'tune.npz', x=np.concatenate(rows), y=np.concatenate(tgt), at=np.array([l[0] for l in L]), n=np.array([l[1] for l in L]), spk=np.array([l[2] for l in L]),
             whole=np.array([l[3:7] for l in L], np.float32), name=np.array([l[7] for l in L]), speakers=np.array([s['name'] for s in S]), f0med=np.array([s['f0med'] for s in S], np.float32))
    print(f'{len(L)} lines and {n} sounds kept, {bad} dropped, {time.time() - t0:.0f} s')


def held(name):
    """train.py's: VCTK's first 24 lines, the first 3 of everybody else's, and the one each raised their voice most in."""
    i = int(name.split('_')[1]); return i <= 24 if name[0] == 'p' else i <= 3 or i == 5001


# ── the network ──
def net(n_spk):
    import torch
    import torch.nn as nn
    from model import Block

    class Tune(nn.Module):
        def __init__(self):
            super().__init__()
            self.phone, self.acc, self.nuc, self.spk = nn.Embedding(len(PHONES), 96), nn.Embedding(3, 16), nn.Embedding(6, 16), nn.Embedding(n_spk, D)
            self.inp = nn.Linear(96 + 32 + 4 + 4 + 8 + 32, D)       # who the sound is, its rules, the reading so far, the whole line, how far along
            self.blocks = nn.ModuleList(Block(D, dil=d) for d in LAYERS); self.drop = nn.Dropout(0.1)
            self.norm, self.out = nn.LayerNorm(D), nn.Linear(D, 4)
            nn.init.normal_(self.spk.weight, std=0.3); nn.init.zeros_(self.out.weight); nn.init.zeros_(self.out.bias)

        def forward(self, x, y, t, spk, whole, given, mask):
            """x (B, N, COLS), y (B, N, 4) partway from noise to a reading, t (B,), spk (B,) or (B, D), whole and given (B, 4), mask (B, N)"""
            c = torch.cat([self.phone(x[..., 0].long()), self.acc(x[..., 1].long().clamp(0, 2)), self.nuc(x[..., 2].long()), torch.log(x[..., 3:4] + FLOOR) + 2.6, x[..., 4:7] / ST], 2)
            k = 2 ** torch.arange(16, device=t.device) * math.pi / 2 ** 6; w = torch.cat([torch.sin(t[:, None] * k), torch.cos(t[:, None] * k)], 1)
            g = torch.cat([whole * given, given, w], 1)[:, None].expand(-1, x.shape[1], -1)
            m = mask[:, None]; h = (self.inp(torch.cat([c, y, g], 2)) + (self.spk(spk) if spk.dim() == 1 else spk)[:, None]).transpose(1, 2) * m
            for b in self.blocks: h = self.drop(b(h)) * m
            return self.out(self.norm(h.transpose(1, 2)))
    return Tune()


def walk(f, x, spk, whole, given, mask, calm=1.0, steps=8, gen=None):
    """One reading: from noise to (B, N, 4) in `steps`, each corrected once (Heun)."""
    import torch
    y = torch.randn(*x.shape[:2], 4, device=x.device, generator=gen) * calm; T = [1 - math.cos(math.pi / 2 * i / steps) for i in range(steps + 1)]
    for a, b in zip(T, T[1:]):
        v = f(x, y, torch.full((len(x),), a, device=x.device), spk, whole, given, mask); z = y + (b - a) * v
        y = z if b >= 1 else y + (b - a) / 2 * (v + f(x, z, torch.full((len(x),), b, device=x.device), spk, whole, given, mask))
    return y


class Lines:
    def __init__(self, d, dev):
        import torch
        z = np.load(Path(d) / 'tune.npz'); self.x, y, self.at, self.n, self.spk, self.whole, self.name = (z[k] for k in ('x', 'y', 'at', 'n', 'spk', 'whole', 'name'))
        self.speakers, self.f0med = z['speakers'].tolist(), z['f0med']; self.dev = dev; self.sec = y[:, 0]
        self.y = np.column_stack([to_len(y[:, 0]), y[:, 1:] / ST]).astype(np.float32)
        ph = self.x[:, 0].astype(int); self.w = np.column_stack([np.ones(len(y)), *[np.where(VOICED[ph], 1.0, 0.25) * (y[:, 0] > 0.005)] * 3]).astype(np.float32)
        last = self.at + self.n - 1; self.w[last] = 0                      # the closing mark is as long as prep.py made it
        h = np.array([held(n) for n in self.name]); self.train, self.held = np.flatnonzero(~h), np.flatnonzero(h)
        v = np.array([n[0] == 'p' for n in self.name[self.train]]); p = np.where(v, 0.4 / v.sum(), 0.6 / (~v).sum()); self.p = p / p.sum()
        self.torch = torch

    def batch(self, ids, rng=None):
        N = -(-int(self.n[ids].max()) // 32) * 32      # a few lengths, or the allocator keeps a block for every one it has seen
        g = lambda a, c: np.stack([np.pad(a[self.at[i]:self.at[i] + self.n[i]], ((0, N - self.n[i]), (0, 0))) for i in ids]).astype(np.float32).reshape(len(ids), N, c)
        x, y, w = g(self.x, COLS), g(self.y, 4), g(self.w, 4); m = (np.arange(N)[None] < self.n[ids][:, None]).astype(np.float32)
        if rng is not None:      # the game's characters each have a pace and a lilt of their own in ORACLE's plan; and lengths are to the nearest 10 ms
            x[..., 3] *= np.exp(rng.normal(0, 0.12, (len(ids), 1)) + rng.normal(0, 0.05, x.shape[:2])); x[..., 4:] *= rng.uniform(0.6, 1.5, (len(ids), 1, 1))
            d = from_len(y[..., 0]); y[..., 0] = np.where(d > 0.005, to_len(np.maximum(d + rng.uniform(-0.005, 0.005, d.shape), 0.003)), y[..., 0])
        T = lambda q: self.torch.from_numpy(np.ascontiguousarray(q)).to(self.dev)
        return T(x), T(y), T(w), T(m), T(self.spk[ids]).long(), T(self.whole[ids])


def train(d, run, minutes, B=64):
    import torch
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'; run = Path(run); run.mkdir(parents=True, exist_ok=True)
    if dev == 'cuda': torch.cuda.set_per_process_memory_fraction(min(1, 1.5e9 / torch.cuda.get_device_properties(0).total_memory))      # there's a game on the same card
    L = Lines(d, dev); rng = np.random.default_rng()
    f, avg = net(len(L.speakers)).to(dev), net(len(L.speakers)).to(dev); avg.load_state_dict(f.state_dict()); log = open(run / 'log.txt', 'a'); step = 0; best = 9
    opt = torch.optim.AdamW(f.parameters(), 6e-4, betas=(0.9, 0.98), weight_decay=0.02)
    amp = torch.amp.GradScaler(dev, enabled=dev == 'cuda')
    def say(s): print(s, flush=True); log.write(s + '\n'); log.flush()
    def loss(net_, ids, rng_, gen=None):
        x, y, w, m, spk, whole = L.batch(ids, rng_); n = len(ids); r = lambda *s: torch.rand(*s, device=dev, generator=gen)
        t = torch.sigmoid(torch.randn(n, device=dev, generator=gen)); e = torch.randn(y.shape, device=dev, generator=gen); q = t[:, None, None]
        given = (r(n, 4) < 0.5).float() * (r(n, 1) < 0.8)
        with torch.autocast(dev, torch.float16, enabled=dev == 'cuda'): v = net_(x, (1 - q) * e + q * y, t, spk, whole, given, m)
        return ((v.float() - (y - e)) ** 2 * w).sum() / w.sum()
    @torch.no_grad()
    def score():
        avg.eval(); g = torch.Generator(dev).manual_seed(0); H = sorted((i for i in L.held if L.name[i][0] == 'p'), key=lambda i: L.n[i]); return float(np.mean([loss(avg, np.array(H[i:i + B]), None, g).item() for i in range(0, len(H), B)]))
    say(f'{len(L.train)} lines to train on, {len(L.held)} held out, {len(L.speakers)} speakers, {sum(p.numel() for p in f.parameters()) / 1e6:.2f}M weights, on {dev}')
    t0 = tl = time.time(); tot = []
    while (u := (time.time() - t0) / (minutes * 60)) < 1:
        ids = rng.choice(L.train, 8 * B, p=L.p); ids = ids[np.argsort(L.n[ids])]; parts = []         # like with like, so a batch isn't mostly padding
        while len(ids): k = min(B, max(4, 64 * B // int(L.n[ids[:B]].max()))); parts.append(ids[:k]); ids = ids[k:]      # and no more than 64 sounds a line's worth
        for q in rng.permutation(len(parts)):
            part = parts[q]
            for g in opt.param_groups: g['lr'] = 6e-4 * min(1, (step + 1) / 500) * (0.05 + 0.95 * 0.5 * (1 + math.cos(math.pi * min(1, u))))
            f.train(); l = loss(f, part, rng); opt.zero_grad(set_to_none=True); amp.scale(l).backward(); amp.unscale_(opt); torch.nn.utils.clip_grad_norm_(f.parameters(), 1.0); amp.step(opt); amp.update(); step += 1; tot.append(l.item())
            k = min(0.999, step / (step + 200))
            with torch.no_grad():
                for a, b in zip(avg.parameters(), f.parameters()): a.lerp_(b, 1 - k)
        if time.time() - tl > (120 if step > 200 else 20):
            s = score(); say(f'{(time.time() - t0) / 60:5.1f} min  step {step}  train {np.mean(tot):.4f}  held out {s:.4f}' + (f'  {torch.cuda.max_memory_reserved() / 1e9:.1f} GB' if dev == 'cuda' else '')); tot = []; tl = time.time()
            if s < best: best = s; keep(run, avg, L)
    s = score(); say(f'done: step {step}, held out {s:.4f}, best {min(s, best):.4f}')
    if s <= best: keep(run, avg, L)


def keep(run, f, L):
    import torch
    torch.save({'net': f.state_dict(), 'speakers': L.speakers, 'f0med': L.f0med.tolist()}, run / 'tune.tmp'); (run / 'tune.tmp').replace(run / 'tune.pt')


def load(run, dev='cpu'):
    import torch
    c = torch.load(Path(run) / 'tune.pt', map_location=dev, weights_only=True); f = net(len(c['speakers'])).to(dev); f.load_state_dict(c['net']); return f.eval(), c


def test(d, run):
    """On held-out VCTK lines, how near its reading is to the speaker's, beside ORACLE's and beside other people's of the same line."""
    import torch
    dev = 'cuda' if torch.cuda.is_available() else 'cpu'; f, c = load(run, dev); L = Lines(d, dev); torch.set_grad_enabled(False)
    H = np.array([i for i in L.held if L.name[i][0] == 'p' and 25 <= L.n[i]]); by = {}
    for i in H: by.setdefault(L.name[i].split('_')[1], []).append(i)
    def cut(i): return slice(L.at[i], L.at[i] + L.n[i])
    cor = lambda a, b: float(np.corrcoef(a, b)[0, 1]) if len(a) > 3 and np.std(a) > 0 and np.std(b) > 0 else np.nan
    def like(i, sec, st):
        ph = L.x[cut(i), 0].astype(int); y = L.y[cut(i)]; v = VOWEL[ph]; r = ~MARK[ph] & (L.sec[cut(i)] > 0.005) & (sec > 0.005); g = MARK[ph]; g[-1] = False
        return [cor(st[v], y[v, 2] * ST), cor(np.log(sec[r]), np.log(L.sec[cut(i)][r])), float(np.std(st[v])), float(np.std(np.log(sec[r]))), 1000 * float(sec[g].mean()) if g.any() else np.nan]
    R = {}
    for i in H:
        x = L.x[cut(i)]; R.setdefault('ORACLE', []).append(like(i, x[:, 3], x[:, 5])); R.setdefault('the speaker', []).append(like(i, L.sec[cut(i)], L.y[cut(i), 2] * ST))
        for j in [j for j in by[L.name[i].split('_')[1]] if j != i and L.n[j] == L.n[i] and (L.x[cut(j), 0] == x[:, 0]).all()][:8]: R.setdefault('somebody else', []).append(like(i, L.sec[cut(j)], L.y[cut(j), 2] * ST))
    for calm in (0.0, 0.5, 0.7, 0.85, 1.0):
        g = torch.Generator(dev).manual_seed(1)
        for k in range(0, len(H), 64):
            ids = H[k:k + 64]; x, y, w, m, spk, whole = L.batch(ids); o = walk(f, x, spk, whole * 0, whole * 0, m, calm, gen=g).cpu().numpy()
            for q, i in zip(o, ids): q = q[:L.n[i]]; R.setdefault(f'tune, calm {calm}', []).append(like(i, from_len(q[:, 0]), q[:, 2] * ST))
    print(f'{len(H)} held-out lines     like the speaker: pitch  length     spread: pitch st  length     gap between words ms')
    for k, r in R.items(): m = np.nanmean(np.array(r), 0); print(f'{k:16s} {len(r):6d}                    {m[0]:5.2f}   {m[1]:5.2f}               {m[2]:5.2f}   {m[3]:5.2f}      {m[4]:6.0f}')


def say(run, plans, out, calm=0.7, seed=1):
    """plans.json: [{speaker, x: [[...] a sound], pace?}] from tune-plan.mjs's features. Writes [{sec, st}] beside it, st from the speaker's middle."""
    import torch
    torch.set_num_threads(2); f, c = load(run); torch.set_grad_enabled(False); P = json.loads(Path(plans).read_text(encoding='utf-8')); R = []
    for i, p in enumerate(P):
        x = torch.tensor(p['x'], dtype=torch.float32)[None]; whole, given = torch.zeros(1, 4), torch.zeros(1, 4)
        for k, q in enumerate(('pace', 'height', 'movement', 'effort')):
            if q in p: whole[0, k] = p[q]; given[0, k] = 1
        g = torch.Generator().manual_seed(seed * 1000 + i); o = walk(f, x, torch.tensor([c['speakers'].index(p['speaker'])]), whole, given, torch.ones(1, x.shape[1]), calm, gen=g)[0].numpy()
        sec = from_len(o[:, 0]) * np.where(MARK[x[0, :, 0].numpy().astype(int)], 1, LONG); sec[-1] = 0.15; R.append({'sec': [round(float(s), 4) for s in sec], 'st': [[round(float(q) * ST, 3) for q in r] for r in o[:, 1:]], 'hz': c['f0med'][c['speakers'].index(p['speaker'])]})
    Path(out).write_text(json.dumps(R)); print(f'{len(R)} lines to {out}')


if __name__ == '__main__':
    a, opt = sys.argv[1:], {}
    for flag in ('--minutes', '--calm', '--seed', '--batch'):
        if flag in a: k = a.index(flag); opt[flag] = float(a[k + 1]); del a[k:k + 2]
    if not a or a[0] not in ('prep', 'train', 'test', 'say'): raise SystemExit(__doc__)
    if a[0] == 'prep': prep(*a[1:])
    elif a[0] == 'train': train(a[1], a[2], opt.get('--minutes', 60), int(opt.get('--batch', 64)))
    elif a[0] == 'test': test(a[1], a[2])
    else: say(*a[1:4], calm=opt.get('--calm', 0.7), seed=int(opt.get('--seed', 1)))
