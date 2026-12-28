"""tone.py: what gravel (rasp.py) can't see: a ring, and smeared pulses, in the clips of a blind test before anybody hears them.

  <venv python> tools/voice-fit/neural/tone.py <test dir>      a folder excite.mjs made

ring    the loudest third octave from 800 to 1600 Hz over its neighbours, less the same in the voice in the game, dB. Run 5 had 8 at
        1 kHz and sounded like a cardboard tube, though its tone in wide bands was right: one loud steady harmonic scores as clear.
pulses  how sharp each cycle is at 1 to 5 kHz (kurtosis over 25 ms). Recordings sit near 4.2 and 5.3; lower is smeared.
"""
import json
import sys
import wave
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfiltfilt

SR = 24000
C = [100 * 2 ** (i / 3) for i in range(21)]


def read(f):
    w = wave.open(str(f)); return np.frombuffer(w.readframes(w.getnframes()), np.int16) / 32768


def frames(x, n, h): return np.stack([x[i:i + n] for i in range(0, len(x) - n, h)])


def thirds(x):
    P = np.abs(np.fft.rfft(frames(x, 2048, 512) * np.hanning(2048))) ** 2; e = P.sum(1); P = P[e > e.max() * 3e-3].mean(0); hz = np.fft.rfftfreq(2048, 1 / SR)
    return np.array([10 * np.log10(P[(hz >= c / 2 ** (1 / 6)) & (hz < c * 2 ** (1 / 6))].mean() + 1e-12) for c in C])


def ring(q): return np.array([q[i] - (q[i - 2] + q[i - 1] + q[i + 1] + q[i + 2]) / 4 for i in (9, 10, 11, 12)])


def pulses(x):
    r = []; e = (frames(x, 600, 300) ** 2).mean(1); ok = e > e.max() * .02
    for band in ((1000, 2500), (2500, 5000)):
        F = frames(sosfiltfilt(butter(4, band, 'band', fs=SR, output='sos'), x), 600, 300)[ok]
        r.append(np.median((F ** 4).mean(1) / ((F ** 2).mean(1) ** 2 + 1e-14)))
    return r


if __name__ == '__main__':
    d = Path(sys.argv[1]); key = json.loads((d / 'key.json').read_text()); R = {}
    for p in json.loads((d / 'pairs.json').read_text()):
        k = key[str(p['n'])]; x = {k[s]: read(d / p[s]) for s in 'ab'}; new = next(c for c in x if c != 'before')
        g = float((ring(thirds(x[new])) - ring(thirds(x['before']))).max()); R.setdefault(new, []).append((g, *pulses(x[new])))
        R.setdefault('before', []).append((0, *pulses(x['before'])))
        print(f"{p['n']:2} {new:8} ring {g:5.1f} dB{'  <- listen to this one' if g > 6 else ''}   {p['text'][:50]}")
    for k, v in R.items(): print(k.ljust(8), 'ring {:5.1f} dB   pulses {:.2f} {:.2f}'.format(*np.mean(v, 0)))
