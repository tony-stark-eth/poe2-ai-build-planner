#!/bin/bash
# Browser build of the Lua-on-Wasm engine. Usage: build-web.sh <output dir>   (Docker only)
OUT=$(mkdir -p "${1:?output dir}" && cd "$1" && pwd)
HERE=$(cd "$(dirname "$0")" && pwd); SP=$(cd "$HERE/../../pob2-headless" && pwd)
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$HERE":/engine:ro -v "$SP":/spike:ro -v "$OUT":/out \
  emscripten/emsdk:latest bash /engine/build-web-in-container.sh
