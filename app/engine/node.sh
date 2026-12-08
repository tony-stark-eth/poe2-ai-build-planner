#!/usr/bin/env bash
# Runs one of the scripts in app/engine/node in Docker (Node 24, the app image), with the PoB2 clone mounted read-only.
# With ENGINE_NODE=host it uses the Node on the machine instead (CI runners have Node 24); /app/... arguments are
# then taken as paths below app/.
# Usage: node.sh <clone> <build.xml>... -- <script.mjs> [arguments before the build files]
# The build files appear as /builds/N.xml and are appended to the script's arguments.
set -euo pipefail
. "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/../../scripts/docker-guard.sh" # memory limit and one container at a time
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(dirname "$HERE")
CLONE=$1; shift
XMLS=(); while [ "$1" != -- ]; do XMLS+=("$1"); shift; done; shift
SCRIPT=$1; shift
if [ "${ENGINE_NODE:-docker}" = host ]; then
  ARGS=("$@")
  for i in "${!ARGS[@]}"; do ARGS[i]=${ARGS[i]/#\/app\//$APP/}; done
  XPATHS=(); for x in ${XMLS[@]+"${XMLS[@]}"}; do XPATHS+=("$(realpath "$x")"); done
  cd "$HERE/node"
  exec node --stack-size=4000 "$SCRIPT" "$CLONE" ${ARGS[@]+"${ARGS[@]}"} ${XPATHS[@]+"${XPATHS[@]}"}
fi
MOUNTS=(); PATHS=(); i=0
for x in ${XMLS[@]+"${XMLS[@]}"}; do
  i=$((i + 1)); MOUNTS+=(-v "$(realpath "$x")":/builds/$i.xml:ro); PATHS+=(/builds/$i.xml)
done
docker image inspect poe2-planner-app:latest >/dev/null 2>&1 || "$APP/build.sh" image
# Output files of the script go to app/src/engine and app/engine/reference, mounted writable; the rest of the app
# stays read-only.
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -e DATA_NOTE \
  -v "$APP":/app:ro -v "$APP/src/engine":/app/src/engine -v "$APP/engine/reference":/app/engine/reference -v "$CLONE":/clone:ro ${MOUNTS[@]+"${MOUNTS[@]}"} -w /app/engine/node \
  poe2-planner-app:latest node --stack-size=4000 "$SCRIPT" /clone "$@" ${PATHS[@]+"${PATHS[@]}"}
