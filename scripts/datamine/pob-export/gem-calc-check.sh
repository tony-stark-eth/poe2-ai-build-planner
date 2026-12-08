#!/bin/sh
# Loads skill gems into new builds of a PoB2 clone, headless under LuaJIT in
# Docker, and prints one ##CALC line per gem (see gem-calc-check.lua).
#
# usage: gem-calc-check.sh <pob2-clone> <granted-id,granted-id,...> [build.xml]
# With a build file each gem is added to that build as its main group.
# The clone is mounted read-only. IMAGE as in run.sh.
set -eu
CLONE=$(cd "${1:?usage: gem-calc-check.sh <pob2-clone> <ids>}" && pwd)
GEMS=${2:?usage: gem-calc-check.sh <pob2-clone> <ids>}
HERE=$(cd "$(dirname "$0")" && pwd)
BASEARGS=""
if [ -n "${3:-}" ]; then
	BASEARGS="-v $(cd "$(dirname "$3")" && pwd)/$(basename "$3"):/base.xml:ro -e BASE=/base.xml"
fi
IMAGE=${IMAGE:-ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest}
flock "${XDG_RUNTIME_DIR:-$HOME/.cache}/poe2-planner-docker.lock" docker run --rm --memory="${PLANNER_DOCKER_MEMORY:-6g}" --memory-swap="${PLANNER_DOCKER_MEMORY:-6g}" --security-opt no-new-privileges \
	--user "$(id -u):$(id -g)" \
	-e HOME=/tmp -e CI=true -e GEMS="$GEMS" $BASEARGS \
	-v "$CLONE":/workdir:ro \
	-v "$HERE":/harness:ro \
	-w /workdir/src \
	"$IMAGE" luajit /harness/gem-calc-check.lua | grep '^##CALC'
