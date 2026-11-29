#!/usr/bin/env bash
# Translator tests on the WebAssembly engine under Node, in Docker. Usage: app/engine/test.sh <PoB2 clone>
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(dirname "$HERE")
CLONE=$(cd "${1:?path of the PoB2 clone}" && pwd)
docker image inspect poe2-planner-app:latest >/dev/null 2>&1 || "$APP/build.sh" image
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e POB2_CLONE=/clone -v "$APP":/app:ro -v "$CLONE":/clone:ro \
  -w /app poe2-planner-app:latest node --stack-size=4000 --test ${ENGINE_TEST_FILES:-"engine/test/*.test.mjs"}
