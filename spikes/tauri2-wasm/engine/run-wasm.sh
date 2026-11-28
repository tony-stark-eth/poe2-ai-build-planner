#!/bin/bash
# usage: run-wasm.sh <pob2-clone> [env VAR=val ...]   (runs entry.lua under Node/Wasm in Docker; clone mounted read-only)
CL=${1:?clone path}; shift
ENVS=(); for kv in "$@"; do ENVS+=(-e "$kv"); done
HERE=$(cd "$(dirname "$0")" && pwd); SP=$(cd "$HERE/../../pob2-headless" && pwd)
exec docker run --rm --user "$(id -u):$(id -g)" --security-opt no-new-privileges -e HOME=/tmp -e CI=true "${ENVS[@]}" \
  -v "$CL":/workdir:ro -v "$SP":/spike:ro -v "$HERE":/engine:ro -w /workdir/src emscripten/emsdk:latest node --stack-size=4000 /engine/build/lua.js /engine/entry.lua
