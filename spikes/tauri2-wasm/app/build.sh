#!/usr/bin/env bash
# Usage: ./build.sh android | linux | web | image
set -euo pipefail
cd "$(dirname "$0")"

IMAGE=poe2-tauri-spike:latest
MODE="${1:-}"
mkdir -p out

# Lua-on-Wasm engine for the in-app benchmark (emscripten Docker image); rebuilt when missing or when its sources changed.
ensure_engine() {
  W=src/engine-wasm/lua-web.wasm
  if [ ! -f "$W" ] || [ -n "$(find ../engine -maxdepth 1 \( -name '*.lua' -o -name '*.c' -o -name 'build-web*' \) -newer "$W" 2>/dev/null)" ]; then
    ../engine/build-web.sh src/engine-wasm
  fi
}

build_image() { docker build -t "$IMAGE" docker; }

run() {
  docker run --rm --user "$(id -u):$(id -g)" \
    -v "$PWD":/app \
    -v poe2spike-cargo:/cache/cargo \
    -v poe2spike-gradle:/cache/gradle \
    -v poe2spike-npm:/cache/npm \
    -v poe2spike-target:/cache/target \
    -v poe2spike-home:/cache/home \
    -w /app "$IMAGE" bash -euo pipefail -c "$1"
}

# cargo is installed in /opt/cargo/bin but CARGO_HOME points at the cache volume
PREP='export PATH=/opt/cargo/bin:$PATH; [ -d node_modules/.bin ] || npm install --no-audit --no-fund'

case "$MODE" in
  web|linux|android) ensure_engine ;;
esac

case "$MODE" in
  image) build_image ;;
  web)
    build_image
    run "$PREP && npm run build" ;;
  linux)
    build_image
    find out -maxdepth 1 -name 'poe2-planner-spike' -delete
    run "$PREP && npx tauri build --debug --no-bundle && cp /cache/target/debug/poe2-planner-spike out/"
    ls -l out/poe2-planner-spike ;;
  android)
    build_image
    find out -maxdepth 1 -name '*.apk' -delete
    run "$PREP
      [ -d src-tauri/gen/android ] || npx tauri android init --ci
      npx tauri android build --debug --apk --target aarch64 --ci
      cp \$(find src-tauri/gen/android/app/build/outputs/apk -name '*.apk' | head -n1) out/poe2-planner-spike-arm64-debug.apk
      aapt dump badging out/poe2-planner-spike-arm64-debug.apk | grep -E 'package:|sdkVersion|native-code|application-label:'
      unzip -l out/poe2-planner-spike-arm64-debug.apk | grep '\.so'"
    ls -l out/*.apk ;;
  *) echo "usage: $0 android|linux|web|image" >&2; exit 2 ;;
esac
