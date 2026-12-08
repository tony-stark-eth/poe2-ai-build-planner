#!/usr/bin/env bash
# Builds Lua 5.2.4 (+ LuaBitOp, luautf8) as WebAssembly in the pinned emscripten image.
# Usage: app/engine/build.sh [output dir]   (default: app/public/engine)
set -euo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../scripts/docker-guard.sh" # memory limit and one container at a time
HERE=$(cd "$(dirname "$0")" && pwd)
OUT=$(mkdir -p "${1:-$HERE/../public/engine}" && cd "${1:-$HERE/../public/engine}" && pwd)
IMAGE='emscripten/emsdk:7.0.1@sha256:73aece2e0ab748487945ad117b79fc4d277e9f656e54fc800a9b1a0a6562715b'
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$HERE":/engine:ro -v "$OUT":/out "$IMAGE" \
  bash /engine/build-in-container.sh
