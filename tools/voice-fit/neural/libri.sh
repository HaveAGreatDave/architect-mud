#!/usr/bin/env bash
# libri.sh: LibriTTS's train-clean-100 from its .tar.gz to training data beside VCTK's, on half the CPU.
#
#   bash tools/voice-fit/neural/libri.sh <python> <train-clean-100.tar.gz> <libri dir> <data dir> [hours]
#
# Unpacks, picks the cleanest speakers (libri.py), writes ORACLE's dictionary, aligns with MFA, drops the
# speakers of neither accent, and writes a .npz each into <data dir>. A step that's done is skipped, so run it
# again after a stop. About an hour for 22 hours of speech.
set -eo pipefail
PY=$1 TAR=$2 L=$3 DATA=$4 HOURS=${5:-22}
HERE=$(dirname "$0"); cap() { "$PY" "$HERE/../cap.py" --share "${CAP:-0.5}" -- "$@"; }
M=${MAMBA:-$USERPROFILE/micromamba}; export MAMBA_ROOT_PREFIX=$M/root PYTHONUTF8=1
step() { echo "$(date +%H:%M) $*"; }

if [ ! -f "$L/raw/done" ]; then
  step unpack; mkdir -p "$L/raw"
  cap "$PY" -I -c "import sys, tarfile; tarfile.open(sys.argv[1]).extractall(sys.argv[2], filter='data')" "$TAR" "$L/raw"
  touch "$L/raw/done"
fi
if [ ! -f "$L/picked.json" ]; then
  step pick; cap "$PY" -I "$HERE/libri.py" pick "$L/raw/LibriTTS/train-clean-100" "$L" --hours "$HOURS"
fi
if [ ! -f "$L/mfa/lines.json" ]; then
  step dictionary; cap node "$HERE/../ddsp/vctk-dict.mjs" "$L" "$L/mfa"
fi
if [ ! -f "$L/mfa/aligned/alignment_analysis.csv" ]; then
  step align
  cap "$M/bin/micromamba.exe" run -n aligner mfa align --clean -j 4 -t "$L/tmp" "$L/mfa/corpus" "$L/mfa/oracle.dict" \
    "$USERPROFILE/Documents/MFA/pretrained_models/acoustic/english_us_arpa.zip" "$L/mfa/aligned" > "$L/align.log" 2>&1 || { tail -20 "$L/align.log"; exit 1; }
fi
step accents; "$PY" -I "$HERE/libri.py" accents "$L"
step prepare; mkdir -p "$DATA"; cap "$PY" -I "$HERE/prep.py" "$L" "$DATA" --procs 4
step "ALL DONE: $(ls "$DATA" | grep -c '^l.*[0-9]\.npz$') LibriTTS speakers and $(ls "$DATA" | grep -c '^p.*[0-9]\.npz$') of VCTK's in $DATA"
