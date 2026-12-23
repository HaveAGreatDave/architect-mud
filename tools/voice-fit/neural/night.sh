#!/usr/bin/env bash
# night.sh: train.py's stages in turn, each started again from its last save if it dies.
# Windows running out of memory has killed two runs (exit 139) that nobody was awake to restart.
#
#   bash tools/voice-fit/neural/night.sh <python> <data dir> <run dir> <stage>:<minutes> ...
#
# Everything runs through ../cap.py, on half the CPU's threads; CAP=0.75 gives it more. OPTS is passed to train.py.
#
# A stage's minutes are by the clock, so a crash costs what it lost and not the morning.
PY=$1 DATA=$2 RUN=$3; shift 3
for s in "$@"; do
  end=$(( $(date +%s) + ${s#*:} * 60 )); tries=0
  while left=$(( (end - $(date +%s)) / 60 )); [ "$left" -ge 2 ]; do
    "$PY" "$(dirname "$0")/../cap.py" --share "${CAP:-0.5}" -- "$PY" "$(dirname "$0")/train.py" "$DATA" "$RUN" $OPTS --stage "${s%%:*}" --minutes "$left"; code=$?
    echo "$(date +%H:%M) EXIT=$code ${s%%:*}"
    [ $code = 0 ] && break
    tries=$((tries + 1)); [ $tries -ge 12 ] && { echo "GAVE UP on ${s%%:*}"; exit 1; }
    sleep 60
  done
done
echo ALL DONE
