#!/bin/bash
# usage: node-test.sh <pob2-clone>   (rebuild first with build-web.sh ../app/src/engine-wasm)
HERE=$(cd "$(dirname "$0")" && pwd)
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e ITER -e FILELIST -v "$1":/workdir:ro -v "$HERE/../app/src":/app-src:ro -v "$HERE":/engine:ro \
  -w /engine emscripten/emsdk:latest node --stack-size=4000 /engine/node-test.mjs
