"""accent-id.py: what accent a pretrained classifier hears, per group of recordings or renders.

  <venv python> tools/voice-fit/ddsp/accent-id.py <out.json> name=<glob>[,<glob>...] ...

The model is CommonAccent's ECAPA (Jzuluaga/accent-id-commonaccent_ecapa, speechbrain, trained on
Common Voice English): 16 accents, among them england, us, canada, scotland, ireland. It can't tell
North West England from the South. Per group: the share of files it labels each accent, and the
mean posterior of 'england' and 'us'. Calibrate on real speakers before reading a render's numbers.
"""
import glob, json, sys
from pathlib import Path
import numpy as np
import soundfile as sf
import torch
from scipy.signal import resample_poly
from speechbrain.inference.classifiers import EncoderClassifier
from speechbrain.utils.fetching import LocalStrategy

clf = EncoderClassifier.from_hparams(source='Jzuluaga/accent-id-commonaccent_ecapa',
                                     savedir=str(Path.home() / '.cache' / 'accent-id-commonaccent_ecapa'),
                                     local_strategy=LocalStrategy.COPY)  # Windows refuses symlinks
labels = clf.hparams.label_encoder.decode_ndim(torch.arange(len(clf.hparams.label_encoder.lab2ind)))


def score(path):
    x, sr = sf.read(path)
    x = x.mean(1) if x.ndim > 1 else x
    x = resample_poly(x, 16000, sr).astype(np.float32)
    out = clf.classify_batch(torch.from_numpy(x)[None])
    p = out[0][0].detach().cpu().numpy()
    p = np.exp(p) if p.max() <= 0 else p   # the model's head gives log posteriors
    return p / p.sum()


def main():
    out = Path(sys.argv[1]); res = {}
    for g in sys.argv[2:]:
        name, pats = g.split('=', 1)
        files = sorted({f for p in pats.split(',') for f in glob.glob(p)})
        P = np.array([score(f) for f in files])
        top = [labels[i] for i in P.argmax(1)]
        share = {l: round(top.count(l) / len(top), 2) for l in sorted(set(top), key=top.count, reverse=True)}
        mean = {l: round(float(P[:, i].mean()), 3) for i, l in enumerate(labels)}
        res[name] = {'files': len(files), 'top_share': share, 'p_england': mean.get('england'), 'p_us': mean.get('us')}
        print(f"{name:12} n{len(files):4}  england {mean.get('england'):.2f}  us {mean.get('us'):.2f}  top {share}")
    json.dump(res, open(out, 'w'), indent=1)


if __name__ == '__main__':
    main()
