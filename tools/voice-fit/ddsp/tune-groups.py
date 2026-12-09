"""tune-groups.py: the pitch habits of groups of speakers, or of renders, measured alike.

  <venv python> tools/voice-fit/ddsp/tune-groups.py <out.json> name=<glob of wavs/flacs>[,<glob>...] ...

Each file is one sentence. Per file, with prosody.py's tracker (autocorrelation, octave-snapped):
  range   90th minus 10th percentile of voiced pitch, semitones
  slope   a straight line through the voiced frames, st/s (declination)
  fall    the line's median minus the median of its last fifth of voiced frames, st (the fall at the end)
  rise    the 95th percentile minus the median, st (how high the accents peak)
Per group: each speaker's medians (a speaker is a file's parent folder), then the median over them.
"""
import glob, json, sys
from pathlib import Path
from multiprocessing import Pool
import numpy as np
HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from prosody import f0_frames, HOP
import soundfile as sf
def read_wav(p):
    x, sr = sf.read(p)
    return (x.mean(1) if x.ndim > 1 else x).astype(np.float32), sr


def one(path):
    try:
        x, sr = read_wav(path)
    except Exception:
        return None
    F = f0_frames(x, sr)
    if len(F) < 20:
        return None
    floor = max(np.percentile(F[:, 2], 10), np.percentile(F[:, 2], 90) - 45)
    voiced = (F[:, 1] > 0.5) & (F[:, 2] > floor + 15)
    hz = F[voiced, 0]; t = np.arange(len(F))[voiced] * HOP
    if len(hz) < 20 or t[-1] - t[0] < 0.6:
        return None
    m = np.median(hz)
    hz = np.where(hz > m * 1.41, hz / 2, np.where(hz < m / 1.41, hz * 2, hz))
    st = 12 * np.log2(hz / 100); med = np.median(st)
    tail = st[int(len(st) * 0.8):]
    return {'spk': Path(path).parent.name, 'range': float(np.percentile(st, 90) - np.percentile(st, 10)),
            'slope': float(np.polyfit(t, st, 1)[0]), 'fall': float(med - np.median(tail)),
            'rise': float(np.percentile(st, 95) - med)}


def main():
    out = Path(sys.argv[1]); groups = {}
    for g in sys.argv[2:]:
        name, pats = g.split('=', 1)
        files = sorted({f for p in pats.split(',') for f in glob.glob(p)})
        groups[name] = files
    allf = [f for fs in groups.values() for f in fs]
    with Pool(8) as pool:
        res = dict(zip(allf, pool.map(one, allf, chunksize=8)))
    result = {}
    keys = ('range', 'slope', 'fall', 'rise')
    for name, files in groups.items():
        per = {}
        for f in files:
            r = res.get(f)
            if r: per.setdefault(r['spk'], []).append(r)
        spk = {s: {k: float(np.median([r[k] for r in rs])) for k in keys} for s, rs in per.items() if len(rs) >= 3}
        agg = {k: round(float(np.median([v[k] for v in spk.values()])), 2) for k in keys}
        result[name] = {'median': agg, 'files': sum(len(v) for v in per.values()), 'speakers': {s: {k: round(v[k], 2) for k in keys} for s, v in spk.items()}}
        print(f"{name:10} {len(spk):3} spk  " + '  '.join(f'{k} {agg[k]:6.2f}' for k in keys))
    json.dump(result, open(out, 'w'), indent=1)


if __name__ == '__main__':
    main()
