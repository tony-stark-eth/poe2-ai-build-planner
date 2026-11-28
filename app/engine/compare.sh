#!/usr/bin/env bash
# Runs builds under LuaJIT (PoB2's own test image) and on the WebAssembly engine under Node, and compares the headline
# numbers to the last digit. Each build runs in a fresh process on both sides.
# Usage: app/engine/compare.sh <clone> [build.xml ...]   (default: the realistic build of the spike)
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(dirname "$HERE")
ROOT=$(cd "$APP/.." && pwd)
CLONE=$(cd "${1:?clone path}" && pwd); shift
[ $# -gt 0 ] || set -- "$ROOT/spikes/pob2-headless/sample-build-realistic.xml"
LJIMG=ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest
T=$(mktemp -d); trap 'find "$T" -type f -delete; rmdir "$T"' EXIT
echo "load average: $(cut -d' ' -f1-3 /proc/loadavg)"
FAILED=0
for xml in "$@"; do
  name=$(basename "$xml")
  docker run --rm --security-opt no-new-privileges -e HOME=/tmp -e CI=true -e XML=/build.xml \
    -v "$CLONE":/workdir:ro -v "$HERE/lua":/engine:ro -v "$(realpath "$xml")":/build.xml:ro -w /workdir/src \
    "$LJIMG" luajit /engine/check.lua 2>&1 | grep '^CHECK' > "$T/lj.txt"
  "$HERE/node.sh" "$CLONE" "$xml" -- run.mjs /app/src/engine/pob-manifest.json 2> "$T/wasm.err" | grep '^CHECK' > "$T/wasm.txt"
  echo ">> $name  ($(tail -1 "$T/wasm.err" | sed 's/^[^ ]*: //' ), wasm $(head -1 "$T/wasm.err"))"
  paste -d'|' "$T/lj.txt" "$T/wasm.txt" | awk -F'|' '{ split($1, a, "="); split($2, b, "=");
    printf "  %-14s luajit=%-22s wasm=%-22s %s\n", substr(a[1], 7), a[2], b[2], ($1 == $2 ? "same" : "DIFF") }'
  if [ "$(wc -l < "$T/lj.txt")" -ne 10 ] || ! cmp -s "$T/lj.txt" "$T/wasm.txt"; then
    echo "  => MISMATCH for $name"; FAILED=1
  else
    echo "  => IDENTICAL for $name"
  fi
done
exit $FAILED
