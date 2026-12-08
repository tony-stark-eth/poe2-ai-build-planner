#!/usr/bin/env bash
# Usage: ./build.sh web | lint | test | e2e | assistant-bridge | linux | android | image
# Everything runs in Docker; nothing is installed on the host.
set -euo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../scripts/docker-guard.sh" # memory limit and one container at a time
cd "$(dirname "$0")"

IMAGE=poe2-planner-app:latest
PLAYWRIGHT_IMAGE=mcr.microsoft.com/playwright:v1.55.0-noble
MODE="${1:-}"
mkdir -p out

build_image() { docker build -t "$IMAGE" docker; }

# Own target volume for this app; cargo, gradle and npm caches are shared with the spike.
# Extra docker arguments, set by the test target when TREE_EXPORT points to a real export.
RUN_ARGS=()
run() {
  docker run --rm --user "$(id -u):$(id -g)" ${RUN_ARGS[@]+"${RUN_ARGS[@]}"} \
    -v "$PWD":/app \
    -v poe2spike-cargo:/cache/cargo \
    -v poe2spike-gradle:/cache/gradle \
    -v poe2spike-npm:/cache/npm \
    -v poe2app-target:/cache/target \
    -v poe2app-home:/cache/home \
    -w /app "$IMAGE" bash -euo pipefail -c "$1"
}

# cargo is installed in /opt/cargo/bin but CARGO_HOME points at the cache volume
PREP='export PATH=/opt/cargo/bin:$PATH; [ node_modules/.package-lock.json -nt package.json ] || npm install --no-audit --no-fund'

case "$MODE" in
  image) build_image ;;
  web)
    build_image
    run "$PREP && npm run build" ;;
  lint)
    build_image
    run "$PREP && npm run lint" ;;
  test)
    build_image
    # Tests against the real tree run only when TREE_EXPORT points to a data.json on the host.
    if [ -n "${TREE_EXPORT:-}" ]; then
      RUN_ARGS=(-v "$(realpath "$TREE_EXPORT")":/data/tree-export.json:ro -e TREE_EXPORT=/data/tree-export.json)
    fi
    run "$PREP && npm test" ;;
  e2e)
    build_image
    run "$PREP && npm run build"
    # headless Chromium from the Playwright image against the built dist/ served by vite preview
    # E2E_OUT: host directory for the screenshots and the tour result of the live specs.
    # E2E_ONLY: one spec file (for example e2e/phoneflow.spec.ts): only the live specs of that file run, not both suites.
    # BEST_EXPORT, BEST_CLASS: the best-build export (e2e/bestexport.spec.ts): keys, run, takeover or real, and the class.
    # E2E_RETRIES: retries of a failed spec in that case (default 2).
    # E2E_CPUS: CPU limit of the Playwright container (0.5 is about a phone's speed for the engine).
    # E2E_FIXED: spec files (space separated): only the fixed specs of those files run. E2E_REPEAT=<n> repeats them n times
    # on four workers, to find a flake that one green run hides (run it with E2E_CPUS=2).
    OUT_ARGS=()
    if [ -n "${E2E_OUT:-}" ]; then
      mkdir -p "$E2E_OUT"
      OUT_ARGS=(-v "$(realpath "$E2E_OUT")":/e2e-out -e E2E_OUT=/e2e-out)
    fi
    CPU_ARGS=()
    # BEST_FILE_DIR: a directory of published best-build files the guide mode answers the Pages address with (read only)
    FILE_ARGS=()
    if [ -n "${BEST_FILE_DIR:-}" ]; then FILE_ARGS=(-v "$(realpath "$BEST_FILE_DIR")":/best-files:ro -e BEST_FILE_DIR=/best-files); fi
    if [ -n "${E2E_CPUS:-}" ]; then CPU_ARGS=(--cpus "$E2E_CPUS"); fi
    E2E_CMD='npm run e2e && npm run e2e:live'
    if [ -n "${E2E_ONLY:-}" ]; then E2E_CMD='npx playwright test --grep @live --retries="${E2E_RETRIES:-2}" "$E2E_ONLY"'; fi
    if [ -n "${E2E_FIXED:-}" ]; then
      E2E_CMD='npx playwright test --grep-invert @live $E2E_FIXED'
      if [ -n "${E2E_REPEAT:-}" ]; then E2E_CMD="$E2E_CMD"' --repeat-each="$E2E_REPEAT" --workers=4'; fi
    fi
    docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp -e CI=1 -e E2E_ONLY="${E2E_ONLY:-}" -e E2E_FIXED="${E2E_FIXED:-}" -e E2E_REPEAT="${E2E_REPEAT:-}" -e BEST_EXPORT="${BEST_EXPORT:-}" -e BEST_CLASS="${BEST_CLASS:-}" -e BEST_STAGE_FILE="${BEST_STAGE_FILE:-}" -e E2E_RETRIES="${E2E_RETRIES:-2}" ${CPU_ARGS[@]+"${CPU_ARGS[@]}"} ${OUT_ARGS[@]+"${OUT_ARGS[@]}"} ${FILE_ARGS[@]+"${FILE_ARGS[@]}"} \
      -v "$PWD":/app -v "$PWD/../spikes/pob2-headless":/reference-builds:ro -e REFERENCE_BUILD=/reference-builds/sample-build-realistic.xml \
      -w /app "$PLAYWRIGHT_IMAGE" bash -euo pipefail -c "$E2E_CMD" ;;
  assistant-bridge)
    # Acceptance test with a real assistant: the real app (real engine, real tree export from the network) in headless
    # Chromium, its tools served over MCP on 127.0.0.1:47830 (published on the host's loopback only). Needs E2E_OUT: the
    # directory gets client.json (with the access token; never print it), requests.log, ready, and at the end the
    # screenshots. Stops when E2E_OUT/stop appears or after BRIDGE_MINUTES (default 30).
    # Then: scripts/assistant-ask.sh $E2E_OUT <name> <model> <effort> <prompt>; scripts/assistant-digest.mjs <file.jsonl>.
    : "${E2E_OUT:?set E2E_OUT to an empty directory for the results}"
    build_image
    run "$PREP && npm run build"
    mkdir -p "$E2E_OUT"
    docker run --rm --ipc=host --user "$(id -u):$(id -g)" -e HOME=/tmp -e CI=1 -e BRIDGE=1 -e BRIDGE_MINUTES="${BRIDGE_MINUTES:-30}" \
      -p 127.0.0.1:47830:47830 -v "$(realpath "$E2E_OUT")":/e2e-out -e E2E_OUT=/e2e-out \
      -v "$PWD":/app -w /app "$PLAYWRIGHT_IMAGE" bash -euo pipefail -c \
      'npx playwright test e2e/bridge.spec.ts' ;;
  linux)
    build_image
    find out -maxdepth 1 -name 'poe2-planner' -delete
    run "$PREP && npx tauri build --debug --no-bundle && cp /cache/target/debug/poe2-planner out/"
    ls -l out/poe2-planner ;;
  rust-test)
    build_image
    # the Tauri context macro wants the folder of the built page to exist
    run "$PREP && mkdir -p dist && cd src-tauri && cargo test" ;;
  android)
    build_image
    find out -maxdepth 1 -name '*.apk' -delete
    run "$PREP
      [ -d src-tauri/gen/android ] || npx tauri android init --ci
      npx tauri android build --debug --apk --target aarch64 --ci
      cp \$(find src-tauri/gen/android/app/build/outputs/apk -name '*.apk' | head -n1) out/poe2-planner-arm64-debug.apk
      aapt dump badging out/poe2-planner-arm64-debug.apk | grep -E 'package:|sdkVersion|native-code|application-label:'"
    ls -l out/*.apk ;;
  engine)
    # Lua 5.2.4 as WebAssembly into public/engine (needs only Docker)
    bash engine/build.sh ;;
  readme)
    # Milestone table in README.md from the checkboxes in task_plan.md; "readme --check" only compares.
    build_image
    shift
    docker run --rm --user "$(id -u):$(id -g)" -v "$PWD/..":/repo -w /repo "$IMAGE" node scripts/readme-status.mjs "$@" ;;
  licenses)
    # The licence notices of the third-party code the app ships, into src/legal/third-party-licenses.txt (needs cargo, so
    # it runs here and the file is committed); "licenses --check" only compares, as CI does.
    build_image
    shift
    run "$PREP && node scripts/licenses.mjs $*" ;;
  engine-test)
    # Translator tests on the WebAssembly engine under Node. Usage: build.sh engine-test <PoB2 clone>
    bash engine/test.sh "${2:?path of the PoB2 clone}" ;;
  engine-compare)
    # LuaJIT against WebAssembly. Usage: build.sh engine-compare <PoB2 clone> [build.xml ...]
    shift
    bash engine/compare.sh "$@" ;;
  engine-ids)
    # Writes the node ids of the reference builds (engine/reference/*.nodes.json). Usage: build.sh engine-ids <PoB2 clone>
    bash engine/node.sh "${2:?path of the PoB2 clone}" -- ids.mjs /app/src/engine/pob-manifest.json ;;
  rules-dump)
    # The rules of the pinned PoB2 as indented JSON on stdout, to compare two pins with diff. Usage: build.sh rules-dump <PoB2 clone> > rules.json
    bash engine/node.sh "${2:?path of the PoB2 clone}" -- rules-dump.mjs /app/src/engine/pob-manifest.json ;;
  engine-roundtrip)
    # XML read against XML written, and timings of the commands. Usage: build.sh engine-roundtrip <PoB2 clone> [build.xml ...]
    CLONE="${2:?path of the PoB2 clone}"; shift 2
    [ $# -gt 0 ] || set -- engine/reference/*.xml
    bash engine/node.sh "$CLONE" "$@" -- roundtrip.mjs /app/src/engine/pob-manifest.json ;;
  engine-manifest)
    # Rewrites src/engine/pob-manifest.json. Usage: build.sh engine-manifest <PoB2 clone> [build.xml ...]
    shift
    bash engine/make-manifest.sh "$@" ;;
  *) echo "usage: $0 web|lint|test|rust-test|e2e|linux|android|image|engine|engine-test|engine-compare|engine-ids|engine-roundtrip|engine-manifest|rules-dump|readme|licenses" >&2; exit 2 ;;
esac
