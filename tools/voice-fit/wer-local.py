"""wer-local.py: Whisper's word error on the gate set, on a CPU, with no Hugging Face or torch.

  python tools/voice-fit/wer-local.py fetch
  python tools/voice-fit/wer-local.py score <dir>...
  python tools/voice-fit/wer-local.py compare <run A> <run B>

The same measure as ddsp/gate.py (Whisper base.en over ddsp/gate-set.json's 200 lines, a line
counting at most all its words), run through sherpa-onnx's export of Whisper instead of
transformers. It needs `pip install numpy sherpa-onnx`. The model comes from sherpa-onnx's
GitHub releases (about 160 MB) into tools/voice-fit/out/, or set WHISPER_DIR.

`score` reads the .raw files wer-render.mjs writes (one folder per voice), writes asr.json beside
them (each line's text, what Whisper heard, its errors) and prints the word error overall and by
source. `compare` pairs two runs voice by voice and line by line, and gives the change with a 95%
interval from a bootstrap over lines, as gate.py does: a difference of a point or two is often
noise on 200 lines.

The full-precision model is used. The int8 one is faster, but scored ORACLE about 3 points
worse than this and eSpeak about the same, so it counts the synthesis against itself.
"""
import json, os, sys, tarfile, urllib.request
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
NAME = 'sherpa-onnx-whisper-base.en'
MODEL = Path(os.environ.get('WHISPER_DIR') or HERE / 'out' / NAME)
URL = f'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{NAME}.tar.bz2'
LINES = {l['id']: l for l in json.load(open(HERE / 'ddsp' / 'gate-set.json'))['lines']}
# Whisper writes small numbers as digits ("9 rows"); the gate's text spells them.
NUM = {'1': 'one', '2': 'two', '3': 'three', '4': 'four', '5': 'five', '6': 'six', '7': 'seven', '8': 'eight', '9': 'nine', '10': 'ten'}


def words(s):
    s = s.replace('\u2019', "'")
    return [NUM.get(w, w) for w in ''.join(c.lower() if c.isalnum() or c in " '" else ' ' for c in s).split()]


def wer(a, b):
    """Word errors of transcript b against text a, and a's word count."""
    a, b = words(a), words(b)
    D = list(range(len(b) + 1))
    for i in range(1, len(a) + 1):
        prev, D[0] = D[:], i
        for j in range(1, len(b) + 1):
            D[j] = min(prev[j] + 1, D[j - 1] + 1, prev[j - 1] + (a[i - 1] != b[j - 1]))
    return D[len(b)], len(a)


def fetch():
    if (MODEL / 'base.en-encoder.onnx').exists():
        return
    MODEL.parent.mkdir(parents=True, exist_ok=True)
    tmp = MODEL.parent / (NAME + '.tar.bz2')
    print('fetching', URL)
    urllib.request.urlretrieve(URL, tmp)
    with tarfile.open(tmp) as t:
        t.extractall(MODEL.parent, filter='data')
    tmp.unlink()


def score(dirs):
    import sherpa_onnx
    fetch()
    rec = sherpa_onnx.OfflineRecognizer.from_whisper(
        encoder=str(MODEL / 'base.en-encoder.onnx'), decoder=str(MODEL / 'base.en-decoder.onnx'),
        tokens=str(MODEL / 'base.en-tokens.txt'), num_threads=os.cpu_count() or 4, language='en', task='transcribe')
    for d in map(Path, dirs):
        files = sorted(d.glob('*.raw'), key=lambda f: int(f.stem))
        streams = []
        for f in files:
            s = rec.create_stream()
            s.accept_waveform(16000, np.fromfile(f, dtype=np.float32))
            streams.append(s)
        rec.decode_streams(streams)
        out, by = [], {}
        for f, s in zip(files, streams):
            l = LINES[int(f.stem)]
            heard = s.result.text.strip()
            e, n = wer(l['text'], heard)
            e = min(e, n)
            out.append({'id': l['id'], 'src': l['src'], 'e': e, 'n': n, 'text': l['text'], 'heard': heard})
            by.setdefault(l['src'], [0, 0])
            by[l['src']][0] += e; by[l['src']][1] += n
        json.dump(out, open(d / 'asr.json', 'w'), indent=0)
        E, N = sum(r['e'] for r in out), sum(r['n'] for r in out)
        print(f"{d.name:28} WER {100 * E / N:5.1f}%  " + '  '.join(f'{k} {100 * v[0] / v[1]:.1f}' for k, v in sorted(by.items()))
              + f'  ({len(out)} lines, {N} words)')


def compare(a, b):
    a, b = Path(a), Path(b)
    ea, eb, n = [], [], []
    for v in sorted(p.name for p in a.iterdir() if (p / 'asr.json').exists() and (b / p.name / 'asr.json').exists()):
        ra = {r['id']: r for r in json.load(open(a / v / 'asr.json'))}
        rb = {r['id']: r for r in json.load(open(b / v / 'asr.json'))}
        ids = sorted(set(ra) & set(rb))
        x = np.array([ra[i]['e'] for i in ids]); y = np.array([rb[i]['e'] for i in ids]); w = np.array([ra[i]['n'] for i in ids])
        print(f'{v:28} {100 * x.sum() / w.sum():5.1f} -> {100 * y.sum() / w.sum():5.1f}')
        ea.append(x); eb.append(y); n.append(w)
    if not n:
        sys.exit('no voice scored in both runs')
    ea, eb, n = map(np.concatenate, (ea, eb, n))
    idx = np.random.default_rng(0).integers(len(n), size=(2000, len(n)))
    d = (eb[idx].sum(1) - ea[idx].sum(1)) / n[idx].sum(1) * 100
    print(f'pooled {100 * ea.sum() / n.sum():.1f} -> {100 * eb.sum() / n.sum():.1f}   change {100 * (eb.sum() - ea.sum()) / n.sum():+.2f} '
          f'points, 95% [{np.percentile(d, 2.5):+.2f}, {np.percentile(d, 97.5):+.2f}]')


if __name__ == '__main__':
    cmd = sys.argv[1] if len(sys.argv) > 1 else ''
    if cmd == 'fetch': fetch()
    elif cmd == 'score' and len(sys.argv) > 2: score(sys.argv[2:])
    elif cmd == 'compare' and len(sys.argv) == 4: compare(*sys.argv[2:])
    else: sys.exit(__doc__)
