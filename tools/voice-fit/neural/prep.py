"""prep.py: training data for the neural voice stage (tools/voice-fit/neural/README.md).

  <venv python> tools/voice-fit/neural/prep.py <vctk dir> <out dir> [--speakers p360,p361] [--procs 4] [--limit N] [--tag r]

For each North American and English speaker in VCTK (or --speakers): exports ORACLE's tracks for the
speaker's lines with the natural voice of their sex (in RP for the English), warps them onto the recording by MFA's
phones (ddsp/vctk.py timing, ddsp/data.py item), measures the speaker's pitch, and writes
<out dir>/<spk>.npz. A speaker already written is skipped, so a stopped run carries on.
Where <vctk dir> holds a picked.json it's libri.py's or raised.py's, and the speakers and recordings come from that.
--tag r writes <spk>-r.npz, more lines from somebody <out dir> may have already; train.py puts the two together.

Each npz holds every kept line end to end, at 10 ms frames:
  audio  int16 at 24 kHz, 240 samples a frame     tracks float16 (frames, 24), ORACLE's, warped
  phone  int16, index into PHONES                 aux    float16 (frames, 3): accent, place in phone, place in line
  f0     float32 Hz, the speaker's, joined through unvoiced frames
  start, frames (per line), name, f0med
"""
import os
for v in ('OMP_NUM_THREADS', 'OPENBLAS_NUM_THREADS', 'MKL_NUM_THREADS'):
    os.environ.setdefault(v, '1')          # one process per speaker does the parallel work
import json, subprocess, sys, tempfile, time
from collections import Counter
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path
import numpy as np

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent.parent
sys.path[:0] = [str(HERE), str(HERE.parent / 'ddsp')]
SR, HOP = 24000, 240
ACCENT = {'American': None, 'Canadian': None, 'English': 'rp'}
DROP = {'p315', 'p280'}                    # no transcripts; a bad microphone


def speakers(vctk):
    """{speaker: ('M' or 'F', ORACLE's accent)}: GA for the North Americans, RP for the English."""
    if (vctk / 'picked.json').exists():
        P = json.loads((vctk / 'picked.json').read_text(encoding='utf-8'))['speakers']
        return {s: (v['sex'], v['accent']) for s, v in P.items() if not v.get('drop')}
    out = {}
    for l in open(vctk / 'speaker-info.txt', encoding='utf-8'):
        f = l.split()
        if len(f) > 3 and f[3] in ACCENT and f[0] not in DROP:
            out[f[0]] = (f[2], ACCENT[f[3]])
    return out


def join_f0(f0):
    """Pitch with its unvoiced frames filled in a straight line in log Hz."""
    v = np.flatnonzero(f0 > 0)
    if len(v) < 10:
        return None
    med = np.median(f0[v])
    v = v[np.abs(np.log2(f0[v] / med)) < 0.9]      # octave slips
    return np.exp(np.interp(np.arange(len(f0)), v, np.log(f0[v]))).astype(np.float32)


def export(voice, accent, lines, d):
    if accent:
        v = json.loads(Path(voice).read_text(encoding='utf-8')); v['voice']['accent'] = accent
        voice = Path(d) / 'voice.json'; voice.write_text(json.dumps(v), encoding='utf-8')
    lf = Path(d) / 'lines.json'
    lf.write_text(json.dumps(lines), encoding='utf-8')
    subprocess.run(['node', str(ROOT / 'tools/voice-fit/ddsp/export.mjs'), str(voice), str(lf), str(d), '--tracks-only'],
                   check=True, cwd=ROOT, stdout=subprocess.DEVNULL)
    return json.load(open(Path(d) / 'index.json', encoding='utf-8'))


def low():
    """Below normal priority, which node inherits: this runs for minutes on a PC somebody is using."""
    if os.name == 'nt':
        import ctypes
        ctypes.windll.kernel32.SetPriorityClass(ctypes.c_void_p(-1), 0x4000)
    else:
        os.nice(10)


def one(vctk, out, spk, who, limit, tag=''):
    import soundfile as sf
    from scipy.signal import resample_poly, butter, sosfiltfilt
    import data, vctk as V
    from feats import PHONE_IX
    (sex, accent), t0, why = who, time.time(), Counter()
    lines = [l for l in json.load(open(vctk / 'mfa/lines.json')) if l['name'].startswith(spk + '_')][:limit]
    table = json.load(open(vctk / 'mfa/phone-table.json'))
    P = vctk / 'picked.json'
    wavs = {l['name']: Path(l['wav']) for l in json.loads(P.read_text(encoding='utf-8'))['lines']} if P.exists() else {}
    sos = butter(2, 60, 'highpass', fs=SR, output='sos')
    A, T, P, X, F, start, nfr, names = [], [], [], [], [], [], [], []
    at = 0
    with tempfile.TemporaryDirectory() as d:
        idx = export(ROOT / 'data/voice' / f"natural-{'male' if sex == 'M' else 'female'}.json", accent, lines, d)
        for l in lines:
            lid, name = str(l['id']), l['name']
            tg = vctk / 'mfa/aligned' / spk / f'{name}.TextGrid'
            wav = wavs.get(name) or vctk / 'wav48_silence_trimmed' / spk / f'{name}_mic1.flac'
            if not tg.exists() or not wav.exists():
                why['missing'] += 1; continue
            L = idx['lines'][lid]
            ph, bad = V.timing(L['trace'], V.textgrid_phones(tg), table)
            if bad:
                why[bad] += 1; continue
            x, sr = sf.read(wav, dtype='float32')
            it = data.item(Path(d), idx, lid, L, ph, x if x.ndim == 1 else x.mean(1), sr, V.F0_RANGE)
            if it is None:
                why['trace length'] += 1; continue
            f0 = join_f0(it['f0spk'])
            if f0 is None:
                why['unvoiced'] += 1; continue
            n = (len(it['tracks']) + 1) // 2
            y = sosfiltfilt(sos, resample_poly(it['audio'], 1, 2))
            y = np.pad(y, (0, max(0, n * HOP - len(y))))[:n * HOP]
            e = np.sqrt((y.reshape(-1, HOP) ** 2).mean(1)); loud = e[e > e.max() * 0.1]
            y = y * (0.08 / np.sqrt((loud ** 2).mean()))
            y = y * min(1, 0.98 / np.abs(y).max())
            A.append((y * 32767).astype(np.int16))
            T.append(it['tracks'][::2].astype(np.float16))
            P.append(np.array([PHONE_IX[c] for c in it['phone_code'][::2]], np.int16))
            X.append(np.column_stack([it['acc'][::2], it['pos'][::2]]).astype(np.float16))
            F.append(f0[::2]); start.append(at); nfr.append(n); names.append(name); at += n
    if not F:
        return spk, 0, 0, dict(why), time.time() - t0
    F = np.concatenate(F)
    tmp = out / f'{spk}{tag}.tmp.npz'
    np.savez(tmp, audio=np.concatenate(A), tracks=np.concatenate(T), phone=np.concatenate(P), aux=np.concatenate(X), f0=F,
             start=np.array(start), frames=np.array(nfr), name=np.array(names), f0med=np.float32(np.median(F)), sex=np.array(sex), accent=np.array(accent or 'ga'))
    tmp.replace(out / f'{spk}{tag}.npz')
    return spk, len(names), at / 100, dict(why), time.time() - t0


def main():
    a, opt = sys.argv[1:], {}
    for flag in ('--speakers', '--procs', '--limit', '--tag'):
        if flag in a:
            k = a.index(flag); opt[flag] = a[k + 1]; del a[k:k + 2]
    vctk, out = Path(a[0]), Path(a[1])
    out.mkdir(parents=True, exist_ok=True)
    who = speakers(vctk)
    if '--speakers' in opt:
        who = {s: who[s] for s in opt['--speakers'].split(',')}
    tag = f"-{opt['--tag']}" if '--tag' in opt else ''
    todo = {s: x for s, x in who.items() if not (out / f'{s}{tag}.npz').exists()}
    print(f'{len(who)} speakers, {len(todo)} to do', flush=True)
    t0, secs, failed = time.time(), 0, []
    with ProcessPoolExecutor(int(opt.get('--procs', 4)), initializer=low) as ex:
        jobs = {ex.submit(one, vctk, out, s, x, int(opt.get('--limit', 10 ** 9)), tag): s for s, x in todo.items()}
        for f in as_completed(jobs):
            try: spk, n, s, why, t = f.result(); secs += s
            except Exception as e: failed.append(jobs[f]); print(f'{jobs[f]}: FAILED, {str(e)[:200]}', flush=True); continue
            print(f'{spk}: {n} lines, {s / 60:.1f} min of speech, dropped {why}, {t:.0f} s', flush=True)
    print(f'{secs / 60:.0f} min of speech in {time.time() - t0:.0f} s')
    if failed: raise SystemExit(f'{len(failed)} speakers failed ({", ".join(failed)}); run it again for them')


if __name__ == '__main__':
    main()
