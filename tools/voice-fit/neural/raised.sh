#!/usr/bin/env bash
# raised.sh: a folder raised.py has picked lines into, to training data beside what's there, on half the CPU.
#
#   bash tools/voice-fit/neural/raised.sh <python> <picked dir> <data dir>
#
# ORACLE's dictionary, MFA, the accent of any speaker who's new, then <data dir>/<speaker>-r.npz. A step that's
# done is skipped, so run it again after a stop.
set -eo pipefail
PY=$1 L=$2 DATA=$3
HERE=$(dirname "$0"); cap() { "$PY" "$HERE/../cap.py" --share "${CAP:-0.5}" -- "$@"; }
M=${MAMBA:-$USERPROFILE/micromamba}; export MAMBA_ROOT_PREFIX=$M/root PYTHONUTF8=1
step() { echo "$(date +%H:%M) $*"; }

if [ ! -f "$L/mfa/lines.json" ]; then
  step dictionary; cap node "$HERE/../ddsp/vctk-dict.mjs" "$L" "$L/mfa"
fi
if [ ! -f "$L/mfa/aligned/alignment_analysis.csv" ]; then
  step align
  cap "$M/bin/micromamba.exe" run -n aligner mfa align --clean -j 4 -t "$L/tmp" "$L/mfa/corpus" "$L/mfa/oracle.dict" \
    "$USERPROFILE/Documents/MFA/pretrained_models/acoustic/english_us_arpa.zip" "$L/mfa/aligned" > "$L/align.log" 2>&1 || { tail -20 "$L/align.log"; exit 1; }
fi
step accents; "$PY" -I "$HERE/libri.py" accents "$L"
step prepare; mkdir -p "$DATA"; cap "$PY" -I "$HERE/prep.py" "$L" "$DATA" --procs 4 --tag r
step "ALL DONE: $(ls "$DATA" | grep -c -- '-r\.npz$') speakers with raised lines in $DATA"
