"""model.py: SIBYL, the neural voice stage. Two small networks and the critics that train them.

  Acoustic   ORACLE's tracks, phones and pitch, plus who is speaking -> a mel spectrum
             (FastSpeech 2's decoder, with ORACLE as its duration, pitch and energy model)
  Vocoder    a mel spectrum and pitch -> sound, by inverse STFT (Vocos, Siuzdak 2023)

The vocoder also plays a real recording's mel, which is the best the pair could ever do.
Frames are 10 ms; T + 1 frames, centred on 0, 240, 480... samples, make T * 240 samples.
"""
import math
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.nn.utils.parametrizations import weight_norm
from feats import NCOND, PHONES

SR, HOP, NFFT, NMEL = 24000, 240, 1024, 100


def mel_bank(n_fft=NFFT, n_mel=NMEL, lo=0.0, hi=SR / 2):
    m = lambda f: 2595 * math.log10(1 + f / 700)
    pts = 700 * (10 ** (torch.linspace(m(lo), m(hi), n_mel + 2) / 2595) - 1)
    f = torch.linspace(0, SR / 2, n_fft // 2 + 1)[None]
    a, b, c = pts[:-2, None], pts[1:-1, None], pts[2:, None]
    w = torch.clamp(torch.minimum((f - a) / (b - a), (c - f) / (c - b)), min=0)
    return w / w.sum(1, keepdim=True).clamp(min=1e-6)      # even gain, however wide the band


class Mel(nn.Module):
    def __init__(self, n_fft=NFFT, hop=HOP, n_mel=NMEL):
        super().__init__()
        self.n_fft, self.hop = n_fft, hop
        self.register_buffer('win', torch.hann_window(n_fft), persistent=False)
        self.register_buffer('bank', mel_bank(n_fft, n_mel), persistent=False)

    def forward(self, x):
        with torch.autocast('cuda', enabled=False):
            S = torch.stft(x.float(), self.n_fft, self.hop, window=self.win, return_complex=True, center=True)
            return torch.log(torch.clamp(self.bank @ torch.sqrt(S.real ** 2 + S.imag ** 2 + 1e-9), min=1e-4))


class Block(nn.Module):
    """ConvNeXt in one dimension."""
    def __init__(self, d, mult=3, k=7, dil=1, scale=0.2):
        super().__init__()
        self.dw = nn.Conv1d(d, d, k, padding=dil * (k // 2), dilation=dil, groups=d)
        self.norm = nn.LayerNorm(d)
        self.up, self.down = nn.Linear(d, d * mult), nn.Linear(d * mult, d)
        self.g = nn.Parameter(torch.full((d,), scale))

    def forward(self, x):
        y = self.norm(self.dw(x).transpose(1, 2))
        return x + (self.g * self.down(F.gelu(self.up(y)))).transpose(1, 2)


def pitch_feat(f0):
    return (torch.log2(f0 / 150))[:, None]


EFFORT = 3.0        # effort.py's units reach +-this; past it nobody was recorded


class Acoustic(nn.Module):
    def __init__(self, n_spk, d=256, layers=8):
        super().__init__()
        self.register_buffer('mean', torch.zeros(NCOND)); self.register_buffer('std', torch.ones(NCOND))
        self.phone, self.spk = nn.Embedding(len(PHONES), 96), nn.Embedding(n_spk, d)
        self.inp = nn.Conv1d(NCOND + 96 + 2, d, 7, padding=3)          # and pitch, and effort last
        self.blocks = nn.ModuleList(Block(d, dil=[1, 2, 4, 1][i % 4]) for i in range(layers))
        self.norm, self.out = nn.LayerNorm(d), nn.Linear(d, NMEL)

    def forward(self, cond, phone, f0, spk, effort=None):   # (B, T, C), (B, T), (B, T), (B,) or (B, d) for a blend, (B, T)
        c = ((cond - self.mean) / self.std).clamp(-5, 5)
        x = self.inp(torch.cat([torch.cat([c, self.phone(phone)], 2).transpose(1, 2), pitch_feat(f0),
                                (torch.zeros_like(f0) if effort is None else effort.clamp(-EFFORT, EFFORT))[:, None]], 1))
        x = x + (self.spk(spk) if spk.dim() == 1 else spk)[:, :, None]
        for b in self.blocks:
            x = b(x)
        return self.out(self.norm(x.transpose(1, 2))).transpose(1, 2) * 2 - 5


class Vocoder(nn.Module):
    def __init__(self, d=256, layers=8, n_fft=NFFT):
        super().__init__()
        self.n_fft = n_fft
        self.inp = nn.Conv1d(NMEL + 1, d, 7, padding=3)
        self.norm0 = nn.LayerNorm(d)
        self.blocks = nn.ModuleList(Block(d, scale=1 / layers) for _ in range(layers))
        self.norm, self.out = nn.LayerNorm(d), nn.Linear(d, n_fft + 2)
        self.register_buffer('win', torch.hann_window(n_fft), persistent=False)

    def spectrum(self, mel, f0):
        x = self.inp(torch.cat([(mel + 5) / 2, pitch_feat(f0)], 1))
        x = self.norm0(x.transpose(1, 2)).transpose(1, 2)
        for b in self.blocks:
            x = b(x)
        return self.out(self.norm(x.transpose(1, 2))).transpose(1, 2)

    def forward(self, mel, f0):
        h = self.spectrum(mel, f0)
        with torch.autocast('cuda', enabled=False):
            m, p = h.float().chunk(2, 1)
            m = torch.exp(m.clamp(max=6))
            S = torch.complex(m * torch.cos(p), m * torch.sin(p))
            return torch.istft(S, self.n_fft, HOP, window=self.win, center=True, length=(mel.shape[2] - 1) * HOP)


# ── the critics ──
class PeriodD(nn.Module):
    def __init__(self, p, ch=(16, 64, 192, 256)):
        super().__init__()
        self.p = p
        c = (1,) + tuple(ch)
        self.cs = nn.ModuleList([weight_norm(nn.Conv2d(c[i], c[i + 1], (5, 1), (3, 1), (2, 0))) for i in range(len(ch))]
                                + [weight_norm(nn.Conv2d(ch[-1], ch[-1], (5, 1), 1, (2, 0)))])
        self.o = weight_norm(nn.Conv2d(ch[-1], 1, (3, 1), 1, (1, 0)))

    def forward(self, x):
        n = x.shape[1] - x.shape[1] % self.p
        x = x[:, :n].reshape(x.shape[0], 1, -1, self.p)
        fm = []
        for c in self.cs:
            x = F.leaky_relu(c(x), 0.1); fm.append(x)
        return self.o(x), fm


class SpecD(nn.Module):
    def __init__(self, n_fft, ch=48):
        super().__init__()
        self.n_fft = n_fft
        self.register_buffer('win', torch.hann_window(n_fft), persistent=False)
        self.cs = nn.ModuleList(weight_norm(nn.Conv2d(a, ch, k, s, p)) for a, k, s, p in
                                [(1, (7, 5), (2, 2), (3, 2)), (ch, (5, 3), (2, 1), (2, 1)), (ch, (5, 3), (2, 2), (2, 1)), (ch, 3, (2, 1), 1)])
        self.o = weight_norm(nn.Conv2d(ch, 1, 3, 1, 1))

    def forward(self, x):
        with torch.autocast('cuda', enabled=False):
            S = torch.stft(x.float(), self.n_fft, self.n_fft // 4, window=self.win, return_complex=True)
            x = torch.log(torch.sqrt(S.real ** 2 + S.imag ** 2 + 1e-9).clamp(min=1e-4))[:, None]
        fm = []
        for c in self.cs:
            x = F.leaky_relu(c(x), 0.1); fm.append(x)
        return self.o(x), fm


class Critics(nn.Module):
    def __init__(self):
        super().__init__()
        self.ds = nn.ModuleList([PeriodD(p) for p in (2, 3, 5, 7, 11)] + [SpecD(n) for n in (2048, 1024, 512)])

    def forward(self, x):
        return [d(x) for d in self.ds]


class MelD(nn.Module):
    """Real speech or the acoustic half's, patch by patch, from a stretch of mel and what was asked for."""
    def __init__(self, ch=(32, 64, 96, 128)):
        super().__init__()
        self.phone = nn.Embedding(len(PHONES), 32); self.ask = nn.Conv1d(34, NMEL, 1)
        c = (2,) + tuple(ch)
        self.cs = nn.ModuleList(weight_norm(nn.Conv2d(c[i], c[i + 1], (5, 3), (2, 1 + i % 2), (2, 1))) for i in range(len(ch)))
        self.o = weight_norm(nn.Conv2d(ch[-1], 1, 3, 1, 1))

    def forward(self, mel, phone, f0, effort, keep):          # keep: (B,), 0 hides what was asked for
        a = self.ask(torch.cat([self.phone(phone).transpose(1, 2), pitch_feat(f0), effort.clamp(-EFFORT, EFFORT)[:, None]], 1))
        x = torch.stack([(mel + 5) / 2, a * keep[:, None, None]], 1); fm = []
        for c in self.cs:
            x = F.leaky_relu(c(x), 0.2); fm.append(x)
        return self.o(x), fm


class MelCritics(nn.Module):
    """Three of them, on windows of 0.32, 0.64 and 1.28 s. An acoustic half marked on average error alone gives the
    average of every way a sound is said, which is smoother than any of them (GANSpeech, Yang et al. 2021). They aren't told who's speaking:
    one that is can fail a speaker for being loud at all, if they never were in the recordings."""
    def __init__(self, windows=(32, 64, 128)):
        super().__init__()
        self.windows = windows; self.ds = nn.ModuleList(MelD() for _ in windows)

    def forward(self, mel, phone, f0, effort, at, keep):      # at: where each window starts, one a critic
        return [d(mel[:, :, a:a + w], phone[:, a:a + w], f0[:, a:a + w], effort[:, a:a + w], keep) for d, w, a in zip(self.ds, self.windows, at)]


def tilt(mel):
    """effort.py's balance from a log mel: dB of 1 to 4 kHz over 80 Hz to 1 kHz, a frame. (B, T)"""
    b = mel_bank().to(mel.device); m = b.argmax(1) * SR / NFFT; w = 1 / b.max(1).values.clamp(min=1e-6)      # a band's height is one over its width
    P = torch.exp(2 * mel.float()) * w[None, :, None]; lo, hi = (m >= 80) & (m < 1000), (m >= 1000) & (m < 4000)
    return 10 * torch.log10((P[:, hi].sum(1) + 1e-9) / (P[:, lo].sum(1) + 1e-9))


def level(mel):
    """How loud each frame of a log mel is, 80 Hz to 5 kHz, dB. (B, T)"""
    b = mel_bank().to(mel.device); m = b.argmax(1) * SR / NFFT; w = torch.where((m >= 80) & (m < 5000), 1 / b.max(1).values.clamp(min=1e-6), 0.)
    return 10 * torch.log10((torch.exp(2 * mel.float()) * w[None, :, None]).sum(1) + 1e-9)


class MelLoss(nn.Module):
    """L1 between log mels at three resolutions."""
    def __init__(self):
        super().__init__()
        self.ms = nn.ModuleList([Mel(2048, 480, 120), Mel(1024, 240, 100), Mel(512, 120, 40)])

    def forward(self, a, b):
        return sum(F.l1_loss(m(a), m(b)) for m in self.ms) / len(self.ms)


class Fine(nn.Module):
    """L1 between log spectra fine enough to see between the harmonics, up to 6 kHz. MelLoss can't above about 1 kHz:
    its bands are wider than the gaps, so noise in them costs it nothing, and that noise is what's heard as rasp."""
    def __init__(self, n=2048, top=512):
        super().__init__()
        self.n, self.top = n, top
        self.register_buffer('win', torch.hann_window(n), persistent=False)

    def forward(self, a, b):
        with torch.autocast('cuda', enabled=False):
            f = lambda x: torch.log(torch.stft(x.float(), self.n, self.n // 4, window=self.win, return_complex=True)[:, 4:self.top].abs().clamp(min=3e-3))
            return F.l1_loss(f(a), f(b))


BANDS = (80, 1000), (1000, 2500), (2500, 5000)


def unlike(y, f0):
    """How far each 10 ms of y is from repeating itself one cycle of f0 later: log(1 - r) in three bands, (B, 3, T).
    About -3 is a clear vowel's bottom band and 0 is noise. rasp.py measures the same thing after the fact."""
    with torch.autocast('cuda', enabled=False):
        y = y.float(); B, N = y.shape; T = N // HOP
        Y = torch.fft.rfft(y, 2 * N); hz = torch.linspace(0, SR / 2, Y.shape[1], device=y.device)
        z = torch.stack([torch.fft.irfft(Y * torch.sigmoid((hz - a) / (a * 0.06)) * torch.sigmoid((b - hz) / (b * 0.06)), 2 * N)[:, :N] for a, b in BANDS], 1)
        P = SR / F.interpolate(f0[:, None, :T].float(), size=N, mode='linear', align_corners=False)[:, 0]
        t = (torch.arange(N, device=y.device)[None] + P).clamp(max=N - 2); i = t.long(); u = (t - i)[:, None]
        g = lambda k: z.gather(2, k[:, None].expand(-1, 3, -1))
        w = g(i) * (1 - u) + g(i + 1) * u
        avg = lambda q: F.avg_pool1d(q, 720, HOP, 240)[:, :, :T]
        r = avg(z * w) / torch.sqrt(avg(z * z) * avg(w * w) + 1e-10)
        return torch.log(1.02 - r.clamp(-0.2, 1))


def grow(ac):
    """An acoustic half's weights from an older shape: a phone it never had a row for was read as row 0, and before
    effort (2026-12-24) it had no last input, which starts at nothing, so it says what it always said."""
    w, i = ac['phone.weight'], ac['inp.weight']; n, m = len(PHONES) - len(w), NCOND + 96 + 2 - i.shape[1]
    if n > 0: ac = {**ac, 'phone.weight': torch.cat([w, w[:1].expand(n, -1)])}
    return {**ac, 'inp.weight': torch.cat([i, i.new_zeros(i.shape[0], m, i.shape[2])], 1)} if m > 0 else ac


def count(m):
    return sum(p.numel() for p in m.parameters())
