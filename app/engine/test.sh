#!/usr/bin/env bash
# Translator tests on the WebAssembly engine under Node, in Docker. Usage: app/engine/test.sh <PoB2 clone>
set -euo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../scripts/docker-guard.sh" # memory limit and one container at a time
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(dirname "$HERE")
CLONE=$(cd "${1:?path of the PoB2 clone}" && pwd)
docker image inspect poe2-planner-app:latest >/dev/null 2>&1 || "$APP/build.sh" image
# optional api.lua files from before a change, for the tests that compare against them (a host path each)
EXTRA=()
for VAR in TRIGGER_BASELINE_API UNIQUES_BASELINE_API; do
  if [ -n "${!VAR:-}" ]; then
    EXTRA+=(-v "$(realpath "${!VAR}")":"/baseline/$VAR.lua":ro -e "$VAR=/baseline/$VAR.lua")
  fi
done
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e POB2_CLONE=/clone "${EXTRA[@]}" -v "$APP":/app:ro -v "$CLONE":/clone:ro \
  -w /app poe2-planner-app:latest node --stack-size=4000 --test --test-concurrency="${TEST_CONCURRENCY:-4}" ${ENGINE_TEST_FILES:-"engine/test/*.test.mjs"}
