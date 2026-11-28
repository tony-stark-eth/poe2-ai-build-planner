#!/bin/bash
# Headless Chromium run of the built web app (./build.sh web first). Prints the engine benchmark report.
HERE=$(cd "$(dirname "$0")" && pwd)
docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$HERE":/t:ro -v "$HERE/../app/dist":/dist:ro -w /tmp \
  mcr.microsoft.com/playwright:v1.55.0-noble bash -c 'npm init -y >/dev/null && npm i playwright@1.55.0 --no-audit --no-fund >/dev/null 2>&1 && cp /t/browser-test.mjs . && node browser-test.mjs'
