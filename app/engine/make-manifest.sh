#!/usr/bin/env bash
# Writes app/src/engine/pob-manifest.json: the files PoB2 opens during start-up and the calculation of the given builds.
# Usage: app/engine/make-manifest.sh <clone of the fork, branch planner> [build.xml ...]
# The pinned commit is the clone's HEAD. The upstream base is the merge base with the fork's `dev` branch, found
# through the GitHub API (needs `gh`), or set UPSTREAM_BASE.
set -euo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(dirname "$HERE")
CLONE=$(cd "${1:?clone path}" && pwd); shift
ROOT=$(cd "$APP/.." && pwd)
[ $# -gt 0 ] || set -- "$HERE"/reference/*.xml "$ROOT/spikes/pob2-headless/sample-build-realistic.xml"
COMMIT=$(git -C "$CLONE" rev-parse HEAD)
UPSTREAM_BASE=${UPSTREAM_BASE:-$(gh api "repos/tony-stark-eth/PathOfBuilding-PoE2/compare/dev...$COMMIT" --jq .merge_base_commit.sha)}
"$HERE/node.sh" "$CLONE" "$@" -- manifest.mjs "$COMMIT" "$UPSTREAM_BASE" /app/src/engine/pob-manifest.json
