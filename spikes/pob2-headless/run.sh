#!/bin/sh
# usage: run.sh <path-to-pob2-clone> [gen | bench N | startup N]
CLONE=${1:?clone path}; SPIKE=$(cd "$(dirname "$0")" && pwd)
IMG=ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest
MODE=${2:-bench}; N=${3:-50}
dk() { docker run --rm --security-opt no-new-privileges -e HOME=/tmp -e CI=true -e MODE=$1 -e ITER=$2 -v "$CLONE":/workdir:ro -v "$SPIKE":/spike -w /workdir/src $IMG luajit /spike/bench.lua; }
if [ "$MODE" = startup ]; then
  # N fresh processes, one iteration each: start-up time + memory per process
  for i in $(seq 1 $N); do dk bench 1 | grep '^RES \(start\|end\)'; done
elif [ "$MODE" = genreal ] || [ "$MODE" = real ]; then
  dk $MODE $N
else
  dk $MODE $N
fi
