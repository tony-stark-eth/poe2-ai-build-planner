#!/usr/bin/env bash
# Runs builds under LuaJIT (PoB2's own test image) and on the WebAssembly engine under Node, and compares the headline
# numbers to the last digit. Each build runs in a fresh process on both sides.
# Usage: app/engine/compare.sh <clone> [build.xml ...]
# Default builds: the files in reference/ and the realistic build of the spike. A build in reference/ has an
# <name>.expected.json next to it with the LuaJIT numbers and the PoB2 commit; they are checked on every run,
# and WRITE_EXPECTED=1 rewrites them from this LuaJIT run.
set -uo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../scripts/docker-guard.sh" # memory limit and one container at a time
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(dirname "$HERE")
ROOT=$(cd "$APP/.." && pwd)
CLONE=$(cd "${1:?clone path}" && pwd); shift
[ $# -gt 0 ] || set -- "$HERE"/reference/*.xml "$ROOT/spikes/pob2-headless/sample-build-realistic.xml"
COMMIT=$(git -C "$CLONE" rev-parse HEAD)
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
  # LuaJIT numbers as JSON, in the order of the CHECK lines
  nums=$(sed 's/^CHECK \([A-Za-z]*\)=\(.*\)$/    "\1": \2/' "$T/lj.txt" | paste -sd, | sed 's/,/,\n/g')
  json=$(printf '{\n  "commit": "%s",\n  "numbers": {\n%s\n  }\n}\n' "$COMMIT" "$nums")
  exp="${xml%.xml}.expected.json"
  case "$(realpath "$xml")" in "$HERE"/reference/*)
    if [ -n "${WRITE_EXPECTED:-}" ]; then printf '%s\n' "$json" > "$exp"; echo "  wrote $(basename "$exp")"
    elif [ -f "$exp" ] && [ "$(sed -n '/"numbers"/,$p' "$exp")" != "$(printf '%s\n' "$json" | sed -n '/"numbers"/,$p')" ]; then
      echo "  => LuaJIT numbers differ from $(basename "$exp")"; FAILED=1
    fi ;;
  "$ROOT"/spikes/pob2-headless/sample-build-realistic.xml)
    # The example build's numbers (read by e2e/engine.spec.ts) go into reference/expected.json: line 2 (the note) stays
    # as it is, the numbers are the text of the CHECK lines, never parsed (parsing would shorten 998.96666666666681).
    exp="$HERE/reference/expected.json"
    if [ -n "${WRITE_EXPECTED:-}" ]; then
      { sed -n 1,2p "$exp"; printf '  "%s": {\n%s\n  }\n}\n' "$name" "$nums"; } > "$T/expected.json" && cat "$T/expected.json" > "$exp"
      echo "  wrote $(basename "$exp")"
    fi ;;
  esac
  if [ "$(wc -l < "$T/lj.txt")" -ne 10 ] || ! cmp -s "$T/lj.txt" "$T/wasm.txt"; then
    echo "  => MISMATCH for $name"; FAILED=1
  else
    echo "  => IDENTICAL for $name"
  fi
done
exit $FAILED
