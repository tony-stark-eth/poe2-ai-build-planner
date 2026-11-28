#!/bin/bash
# Build the Lua-on-Wasm engine in Docker. Nothing is installed on the host.
cd "$(dirname "$0")"
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD":/engine emscripten/emsdk:latest bash /engine/build-in-container.sh
