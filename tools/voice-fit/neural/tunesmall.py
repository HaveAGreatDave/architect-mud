"""tunesmall.py: tune.py's model in small, for the game: the same reading in one pass where that takes sixteen.

  <venv python> tools/voice-fit/neural/tunesmall.py train <tune dir> <tune run> <game file> <voice.bin> <out dir> --minutes 40
  <venv python> tools/voice-fit/neural/tunesmall.py test  <tune dir> <tune run> <out dir>
  <venv python> tools/voice-fit/neural/tunesmall.py pack  <out dir> <voice.bin> <tune.bin>

speak() has to say how long a line is before it returns, so the model that times it runs on the page's own thread and
has a few milliseconds. The big one is walked from noise to a reading, and each noise always ends at the same reading.
So a small network can learn to go there in one step, with nothing averaged: it's given the noise and told the answer
(Liu et al. 2022, "Flow Straight and Fast"; Salimans and Ho 2022). It needs no recordings, so it also practises on the
game's own lines (web/game-lines.mjs) in the voices the game has.

It's always told the line's pace, how much longer than ORACLE's rules its sounds are, because the game holds a line to
the length ORACLE gave it. pack writes what client/shared/sibyl/tune.js reads; its arithmetic is Small's here.
"""
import json, math, struct, sys, time
from pathlib import Path
import numpy as np
import torch
import torch.nn as nn
import torch.nn.functional as F
HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent / 'ddsp')]
import tune as T
from feats import PHONES

D, DIL, CALM = 128, (1, 2, 4, 8, 2, 1), 0.7


class Block(nn.Module):
    """model.py's, with a plain ReLU: cheaper in JavaScript than a GELU, and no worse here."""
    def __init__(self, d, dil):
        super().__init__()
        self.dw = nn.Conv1d(d, d, 7, padding=dil * 3, dilation=dil, groups=d); self.norm = nn.LayerNorm(d)
        self.up, self.down = nn.Linear(d, d * 3), nn.Linear(d * 3, d); self.g = nn.Parameter(torch.full((d,), 0.2))

    def forward(self, x):
        return x + (self.g * self.down(F.relu(self.up(self.norm(self.dw(x).transpose(1, 2)))))).transpose(1, 2)


class Small(nn.Module):
    def __init__(self):
        super().__init__()
        self.phone, self.acc, self.nuc = nn.Embedding(len(PHONES), 64), nn.Embedding(3, 8), nn.Embedding(6, 8)
        self.who = nn.Linear(256, D, bias=False)                       # the big one's place for a speaker, made smaller
        self.inp = nn.Linear(80 + 4 + 4 + 1, D); self.blocks = nn.ModuleList(Block(D, d) for d in DIL)
        self.norm, self.out = nn.LayerNorm(D), nn.Linear(D, 4); nn.init.zeros_(self.out.weight); nn.init.zeros_(self.out.bias)

    def forward(self, x, z, who, pace, mask):
        c = torch.cat([self.phone(x[..., 0].long()), self.acc(x[..., 1].long().clamp(0, 2)), self.nuc(x[..., 2].long()),
                       torch.log(x[..., 3:4] + T.FLOOR) + 2.6, x[..., 4:7] / T.ST, z, pace[:, None, None].expand(-1, x.shape[1], 1)], 2)
        m = mask[:, None]; h = (self.inp(c) + self.who(who)[:, None]).transpose(1, 2) * m
        for b in self.blocks: h = b(h) * m
        return z + self.out(self.norm(h.transpose(1, 2)))


def meta_of(voice):
    b = Path(voice).read_bytes(); return json.loads(b[4:4 + struct.unpack('<I', b[:4])[0]])


def cast(big, c, meta):
    """The big model's place for each of the game's speakers. Lombard Grid's weren't in its training, so theirs is the middle of the Americans of their sex."""
    W = big.spk.weight; ix = {s: i for i, s in enumerate(c['speakers'])}
    us = lambda sex: torch.stack([W[ix[s]] for s, k in zip(meta['speakers'], meta['cast']) if s in ix and k['sex'] == sex and k.get('accent') != 'rp']).mean(0)
    return torch.stack([W[ix[s]] if s in ix else us(k['sex']) for s, k in zip(meta['speakers'], meta['cast'])])


class Game:
    """The game's own lines, each by whoever its plan was cast as."""
    def __init__(self, base, meta, places, dev):
        idx = json.loads(Path(f'{base}.json').read_text()); self.x = np.fromfile(f'{base}.f32', np.float32).reshape(-1, T.COLS); self.dev = dev
        self.n = np.array([i[1] for i in idx]); self.at = np.r_[0, np.cumsum(self.n)[:-1]]; ix = {s: i for i, s in enumerate(meta['speakers'])}
        self.who = torch.stack([sum(w * places[ix[s]] for s, w in m) / sum(w for _, w in m) for _, _, m in idx])

    def batch(self, ids, rng):
        N = -(-int(self.n[ids].max()) // 32) * 32; x = np.zeros((len(ids), N, T.COLS), np.float32); m = np.zeros((len(ids), N), np.float32)
        for q, i in enumerate(ids): x[q, :self.n[i]] = self.x[self.at[i]:self.at[i] + self.n[i]]; m[q, :self.n[i]] = 1
        x[..., 3] *= np.exp(rng.normal(0, 0.08, (len(ids), 1))); x[..., 4:] *= rng.uniform(0.7, 1.4, (len(ids), 1, 1))
        return torch.from_numpy(x).to(self.dev), torch.from_numpy(m).to(self.dev), self.who[torch.from_numpy(ids).to(self.dev)]


def answers(big, x, who, pace, m, z, steps=6):
    """Where the big model takes this noise: tune.walk from a start that's given."""
    n = len(x); whole = torch.zeros(n, 4, device=x.device); whole[:, 0] = pace; given = torch.zeros_like(whole); given[:, 0] = 1; y = z
    G = [1 - math.cos(math.pi / 2 * i / steps) for i in range(steps + 1)]; at = lambda q: torch.full((n,), q, device=x.device)
    for a, b in zip(G, G[1:]):
        v = big(x, y, at(a), who, whole, given, m).float(); q = y + (b - a) * v
        y = q if b >= 1 else y + (b - a) / 2 * (v + big(x, q, at(b), who, whole, given, m).float())
    return y


def weights(x, m):
    ph = x[..., 0].long(); v = torch.from_numpy(T.VOICED).to(x.device)[ph].float() * 0.85 + 0.15; w = torch.stack([torch.ones_like(v), v, v, v], 2) * m[..., None]
    w[torch.arange(len(x)), m.sum(1).long() - 1] = 0; return w      # the closing mark's length is the line's own


def train(d, run, game, voice, out, minutes, B=64):
    dev = 'cuda'; out = Path(out); out.mkdir(parents=True, exist_ok=True); torch.set_num_threads(2)
    torch.cuda.set_per_process_memory_fraction(min(1, 1.5e9 / torch.cuda.get_device_properties(0).total_memory))      # there's a game on the same card
    big, c = T.load(run, dev); big.requires_grad_(False); meta = meta_of(voice); places = cast(big, c, meta); L = T.Lines(d, dev); G = Game(game, meta, places, dev); rng = np.random.default_rng(0)
    us = torch.stack([places[i] for i, k in enumerate(meta['cast']) if k.get('accent') != 'rp']); rp = {s for s, k in zip(meta['speakers'], meta['cast']) if k.get('accent') == 'rp'}; isrp = np.array([L.speakers[s] in rp for s in L.spk])
    f, avg = Small().to(dev), Small().to(dev); avg.load_state_dict(f.state_dict()); opt = torch.optim.AdamW(f.parameters(), 1.5e-3, betas=(0.9, 0.98), weight_decay=0.01); amp = torch.amp.GradScaler(dev)
    print(f'{sum(p.numel() for p in f.parameters()) / 1e6:.2f}M weights, {len(L.train)} recorded lines and {len(G.n)} of the game\'s', flush=True)
    pool, step, tot, t0, tl = [], 0, [], time.time(), time.time()
    def fresh():
        with torch.no_grad(), torch.autocast(dev, torch.float16):
            if rng.random() < 0.4:
                ids = rng.integers(len(G.n), size=B * 4); ids = ids[np.argsort(G.n[ids])]; k = rng.integers(4); ids = ids[k * B:(k + 1) * B]; ids = ids[:max(4, 5000 // int(G.n[ids].max()))]; x, m, who = G.batch(ids, rng)
            else:
                ids = rng.choice(L.train, B * 4, p=L.p); ids = ids[np.argsort(L.n[ids])]; k = rng.integers(4); ids = ids[k * B:(k + 1) * B]; ids = ids[:max(4, 5000 // int(L.n[ids].max()))]
                x, _, _, m, spk, _ = L.batch(ids, rng); who = big.spk(spk)
                # half of them by somebody in the game, or a mix of two; an English speaker's plan is in RP and stays theirs
                sw = torch.from_numpy((rng.random(len(ids)) < 0.5) & ~isrp[ids]).to(dev)[:, None]; a, b = (us[torch.from_numpy(rng.integers(len(us), size=len(ids))).to(dev)] for _ in range(2)); u = torch.from_numpy(np.where(rng.random(len(ids)) < 0.4, 1, rng.uniform(0.5, 1, len(ids))).astype(np.float32)).to(dev)[:, None]
                who = torch.where(sw, u * a + (1 - u) * b, who)
            pace = torch.from_numpy(rng.normal(0.17, 0.18, len(x)).astype(np.float32)).to(dev); z = torch.randn(*x.shape[:2], 4, device=dev) * CALM
            return x, z, who, pace, m, answers(big, x, who, pace, m, z), weights(x, m)
    def miss(net, b): x, z, who, pace, m, y, w = b; return (F.smooth_l1_loss(net(x, z, who, pace, m).float(), y, beta=0.3, reduction='none') * w).sum() / w.sum()
    hold = [fresh() for _ in range(12)]
    while (u := (time.time() - t0) / (minutes * 60)) < 1:
        pool.append(fresh()); pool = pool[-300:]
        for _ in range(4):
            b = pool[-1] if _ == 0 else pool[rng.integers(len(pool))]
            for g in opt.param_groups: g['lr'] = 1.5e-3 * min(1, (step + 1) / 500) * (0.02 + 0.98 * 0.5 * (1 + math.cos(math.pi * u)))
            with torch.autocast(dev, torch.float16): l = miss(f, b)
            opt.zero_grad(set_to_none=True); amp.scale(l).backward(); amp.unscale_(opt); torch.nn.utils.clip_grad_norm_(f.parameters(), 1.0); amp.step(opt); amp.update(); step += 1; tot.append(l.detach())
            k = min(0.999, step / (step + 200))
            with torch.no_grad():
                for a, q in zip(avg.parameters(), f.parameters()): a.lerp_(q, 1 - k)
        if time.time() - tl > 120:
            tl = time.time()
            with torch.no_grad(), torch.autocast(dev, torch.float16): h = float(np.mean([miss(avg, b).item() for b in hold]))
            print(f'{(time.time() - t0) / 60:5.1f} min  step {step}  train {torch.stack(tot).mean().item():.4f}  fresh {h:.4f}  {torch.cuda.max_memory_reserved() / 1e9:.1f} GB', flush=True); tot = []; torch.save({'net': avg.state_dict(), 'places': places.cpu(), 'speakers': meta['speakers']}, out / 'small.pt')
    torch.save({'net': avg.state_dict(), 'places': places.cpu(), 'speakers': meta['speakers']}, out / 'small.pt'); print(f'done: step {step}', flush=True)


def load(out, dev='cpu'):
    c = torch.load(Path(out) / 'small.pt', map_location=dev, weights_only=True); f = Small().to(dev); f.load_state_dict(c['net']); return f.eval(), c


@torch.no_grad()
def test(d, run, out, count=640):
    """The small one beside the big one and the speaker, on held-out lines at the speaker's own pace."""
    dev = 'cuda'; torch.set_num_threads(2); big, c = T.load(run, dev); f, _ = load(out, dev); L = T.Lines(d, dev); H = np.array([i for i in L.held if L.name[i][0] == 'p' and L.n[i] >= 25]); H = np.random.default_rng(0).choice(H, count, replace=False)
    cor = lambda a, b: float(np.corrcoef(a, b)[0, 1]); R = {}
    for k in range(0, len(H), 64):
        ids = H[k:k + 64]; x, y, w, m, spk, whole = L.batch(ids); z = torch.randn(*x.shape[:2], 4, device=dev, generator=torch.Generator(dev).manual_seed(k)) * CALM; who = big.spk(spk)
        a, b = answers(big, x, who, whole[:, 0], m, z, 8), f(x, z, who, whole[:, 0], m)
        for tag, o in (('big, 16 passes', a), ('small, 1 pass', b)):
            for q, p, i in zip(o.cpu().numpy(), a.cpu().numpy(), ids):
                n = L.n[i] - 1; s = slice(L.at[i], L.at[i] + n); ph = L.x[s, 0].astype(int); v = T.VOWEL[ph]; r = ~T.MARK[ph]; dq, dp, dt = T.from_len(q[:n, 0]), T.from_len(p[:n, 0]), L.sec[s]
                R.setdefault(tag, []).append([cor(q[:n, 2][v], L.y[s, 2][v]), cor(np.log(dq[r] + .003), np.log(dt[r] + .003)), q[:n, 2][v].std() * T.ST, np.log(dq[r] + .003).std(), dq[r].sum() / dt[r].sum(), dq[~r].sum(), dt[~r].sum(), cor(q[:n, 2][v], p[:n, 2][v]), cor(np.log(dq[r] + .003), np.log(dp[r] + .003))])
    print('                like the speaker: pitch  length   spread: pitch st  length   sounds\' time   gaps s (person)   like the big one: pitch  length')
    for k, r in R.items(): q = np.nanmean(np.array(r), 0); print(f'{k:16s}                {q[0]:5.2f}   {q[1]:5.2f}            {q[2]:5.2f}    {q[3]:5.2f}       {q[4]:5.3f}       {q[5]:.3f} ({q[6]:.3f})                     {q[7]:5.2f}   {q[8]:5.2f}')


def pack(out, voice, path):
    f, c = load(out); S = {k: v.float().numpy() for k, v in f.state_dict().items()}; S['spk'] = (f.who(c['places'])).detach().numpy(); del S['who.weight']; dirs, blob, at = {}, [], 0
    for k, a in S.items():
        if k.endswith('dw.weight'): a = a[:, 0]
        if a.ndim == 2 and a.size > 4096 and k != 'spk':
            s = np.abs(a).max(1, keepdims=True) / 127; s[s == 0] = 1; b = s.astype('<f4').tobytes() + np.round(a / s).astype(np.int8).tobytes(); kind = 'i8'
        else: b = a.astype('<f4').tobytes(); kind = 'f32'
        b += b'\0' * (-len(b) % 4); dirs[k] = {'shape': list(a.shape), 'at': at, 'kind': kind}; blob.append(b); at += len(b)
    assert c['speakers'] == meta_of(voice)['speakers'], 'tune.bin has to have voice.bin\'s speakers, in its order'
    head = json.dumps({'d': D, 'dil': DIL, 'phones': PHONES, 'speakers': c['speakers'], 'tensors': dirs}, separators=(',', ':')).encode(); head += b' ' * (-len(head) % 4)
    Path(path).write_bytes(struct.pack('<I', len(head)) + head + b''.join(blob)); print(f'{path}: {Path(path).stat().st_size / 1e3:.0f} KB')
    # what check.mjs's kin (web/tune-check.mjs) holds the JavaScript to: a few lines' numbers, in and out
    g = torch.Generator().manual_seed(0); J = []
    for n, who in ((9, 3), (47, 40), (130, 70)):
        x = torch.zeros(1, n, 7); x[..., 0] = torch.randint(0, len(PHONES), (1, n), generator=g); x[..., 1] = torch.randint(0, 3, (1, n), generator=g); x[..., 2] = torch.randint(0, 5, (1, n), generator=g); x[..., 3] = torch.rand(1, n, generator=g) * .2; x[..., 4:] = torch.randn(1, n, 3, generator=g) * 2
        z = torch.randn(1, n, 4, generator=g) * CALM; y = f(x, z, c['places'][who][None], torch.tensor([0.1]), torch.ones(1, n)); J.append({'x': x[0].tolist(), 'z': z[0].flatten().tolist(), 'who': who, 'pace': 0.1, 'y': y[0].detach().flatten().tolist()})
    (Path(out) / 'parity.json').write_text(json.dumps(J))


if __name__ == '__main__':
    a, minutes = sys.argv[1:], 40
    if '--minutes' in a: k = a.index('--minutes'); minutes = float(a[k + 1]); del a[k:k + 2]
    if a[:1] == ['train'] and len(a) == 6: train(*a[1:], minutes)
    elif a[:1] == ['test'] and len(a) == 4: test(*a[1:])
    elif a[:1] == ['pack'] and len(a) == 4: pack(*a[1:])
    else: raise SystemExit(__doc__)
