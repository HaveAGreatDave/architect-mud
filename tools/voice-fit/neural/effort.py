"""effort.py: how hard each moment of a recording is said, against its speaker's own middle.

Raising the voice tips the balance of its spectrum: 1 to 4 kHz comes up against what's under it. So does
going from one sound to the next, and that swings further, so each voiced frame is measured against the same
speaker saying the same phone, and the differences are averaged over about a second. Pitch isn't in it: the
network has that already. 0 is the speaker's middle and 1 is STEP dB over it.
"""
import numpy as np
from feats import PHONES

SR, HOP, N = 24000, 240, 1024
STEP, WIDTH, LEAST = 3.0, 45, 12           # dB a unit; the average's sigma, frames; voiced frames a phone needs to have its own middle
VOWELS = np.array([p[:2] in ('IY', 'IH', 'EH', 'AE', 'AA', 'AO', 'UH', 'UW', 'ER', 'AH', 'AX', 'EY', 'AY', 'OY', 'OW', 'AW', 'LO') for p in PHONES])


def balance(x):
    """(dB of 1 to 4 kHz over 80 Hz to 1 kHz, dB of the whole) a frame, from int16 or float samples at 24 kHz."""
    x = np.asarray(x, np.float32); T = len(x) // HOP; hz = SR / N
    x = np.pad(x, (N // 2, N)); w = np.hanning(N).astype(np.float32); out = np.zeros((T, 2), np.float32)
    a, b, c = (int(round(f / hz)) for f in (80, 1000, 4000))
    V = np.lib.stride_tricks.sliding_window_view(x, N)[::HOP]
    for i in range(0, T, 4096):
        P = np.abs(np.fft.rfft(V[i:min(T, i + 4096)] * w, axis=1)) ** 2
        lo, hi = P[:, a:b].sum(1) + 1e-9, P[:, b:c].sum(1) + 1e-9
        out[i:i + len(P)] = np.stack([10 * np.log10(hi / lo), 10 * np.log10(hi + lo)], 1)
    return out


def smooth(v, w):
    """v averaged under a Gaussian, counting frames by w. Far from any that count it goes to 0."""
    n = WIDTH * 3; k = np.exp(-0.5 * (np.arange(-n, n + 1) / WIDTH) ** 2)
    f = lambda y: np.convolve(np.pad(y, n), k, 'valid')
    return f(v * w) / (f(w) + 4)


def effort(bal, phone, lines, plain=None):
    """One number a frame for one speaker. lines: [(start, frames)], all of theirs, since the middle is taken over them.
    plain: which of them weren't picked for being loud (bools). The middle is theirs alone, where there are ten."""
    d, use = bal[:, 0].copy(), np.zeros(len(bal), bool)
    for s, n in lines:
        e = bal[s:s + n, 1]; use[s:s + n] = VOWELS[phone[s:s + n]] & (e > np.percentile(e, 95) - 25)
    calm = np.ones(len(bal), bool)
    if plain is not None and sum(plain) >= 10:
        for (s, n), q in zip(lines, plain): calm[s:s + n] = q
    for p in np.unique(phone[use]):
        m = use & (phone == p); c = m & calm
        if c.sum() < LEAST: use &= ~m
        else: d[m] -= np.median(d[c])
    d = np.clip(d, -12, 12)
    out = np.zeros(len(bal), np.float32)
    for s, n in lines:
        out[s:s + n] = smooth(d[s:s + n], use[s:s + n].astype(float)) / STEP
    return out - np.median(out[calm])
