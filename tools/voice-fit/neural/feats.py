"""feats.py: what the neural voice stage reads. No PyTorch, so prep.py's workers stay small."""
import sys
from collections import defaultdict
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'ddsp'))
from phones import PHONES as _P

# DT, the tapped T, is newer than phones.py; any other phone it lacks lands there too. RP's own START, LOT, TRAP
# and GOOSE did until 2026-12-23. Add to the end only: model.grow() starts a new one as the slot it shared.
PHONES = ['DT'] + _P + ['AAR', 'LOTR', 'AER', 'UWR']
PHONE_IX = defaultdict(int, {p: i for i, p in enumerate(PHONES)})
TRACK = ['f0', 'jitA', 'jitB', 'av', 'ah', 'af', 'f1', 'f2', 'f3', 'f4', 'q1', 'q2', 'q3', 'q4',
         'nf', 'nq', 'nzf', 'nzdb', 'tilt', 'closure', 'rd', 'creak', 'fb', 'ff']
LOG = [TRACK.index(k) for k in ('f1', 'f2', 'f3', 'f4', 'q1', 'q2', 'q3', 'q4', 'nf', 'nq', 'nzf', 'tilt', 'rd')]
# Pitch comes in on its own, from the speaker in training and from ORACLE in use; jitter is noise.
USE = [i for i, k in enumerate(TRACK) if k not in ('f0', 'jitA', 'jitB')]
NCOND = len(USE) + 3                       # and accent, place in phone, place in line


def cond(tracks, aux):
    """(frames, NCOND) from ORACLE's tracks and prep.py's aux, unnormalised."""
    t = np.asarray(tracks, np.float32).copy()
    t[:, LOG] = np.log(np.maximum(t[:, LOG], 1e-3))
    return np.concatenate([t[:, USE], np.asarray(aux, np.float32)], 1)
