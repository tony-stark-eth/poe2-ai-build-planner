#!/bin/sh
# Run Path of Building 2's data exporter headless, in Docker, under LuaJIT.
#
# usage: run.sh <pob2-clone> <extracted-game-files> [script ...]
#
#   <pob2-clone>            a PoB2 checkout; its src/Data (and src/Export/*.txt
#                           lists some scripts write) change in place, like the
#                           GUI would change them. `git -C <clone> checkout -- .`
#                           undoes it.
#   <extracted-game-files>  the folder bun_extract_file filled (data/..., metadata/...),
#                           as made from the lists of GGPKData:GetNeededFiles.
#                           It is copied first and never written to.
#   script ...              names from src/Export/Scripts; none means the GUI's
#                           "Run All" order.
#
#                           A name that starts with "/extra/" is a script of
#                           our own, read from the folder EXTRA.
#
# Environment: WORK (a folder for the copy of the game files and the log;
# default: a new folder under ${TMPDIR:-/tmp}), IMAGE (default PoB2's test image),
# EXTRA (a folder of own scripts, mounted read-only at /extra), OUT (a folder
# own scripts may write to, mounted at /out).
#
# Game files and the generated data are game data: keep both out of this
# repository.
set -eu
CLONE=$(cd "${1:?usage: run.sh <pob2-clone> <extracted-game-files> [script ...]}" && pwd)
RAW=$(cd "${2:?usage: run.sh <pob2-clone> <extracted-game-files> [script ...]}" && pwd)
shift 2
HERE=$(cd "$(dirname "$0")" && pwd)
IMAGE=${IMAGE:-ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest}
WORK=${WORK:-$(mktemp -d "${TMPDIR:-/tmp}/pob-export.XXXXXX")}

[ -f "$CLONE/src/Export/Main.lua" ] || { echo "not a PoB2 clone: $CLONE" >&2; exit 2; }
[ -d "$RAW/data" ] || { echo "no data/ folder in $RAW" >&2; exit 2; }

# Scripts/enums.lua writes into the game file folder, as on Windows; work on a copy.
mkdir -p "$WORK"
if [ -e "$WORK/ggpk" ]; then
	chmod -R u+w "$WORK/ggpk"
	rm -r "$WORK/ggpk"
fi
cp -r "$RAW" "$WORK/ggpk"
chmod -R u+w "$WORK/ggpk"

EXTRA_DIR=""
if [ -n "${EXTRA:-}" ]; then
	EXTRA_DIR=$(cd "$EXTRA" && pwd)
fi
OUT_DIR=""
if [ -n "${OUT:-}" ]; then
	mkdir -p "$OUT"
	OUT_DIR=$(cd "$OUT" && pwd)
fi

echo "work folder: $WORK" >&2
touch "$WORK/started"
sleep 1
set +e
docker run --rm --security-opt no-new-privileges \
	--user "$(id -u):$(id -g)" \
	-e HOME=/tmp -e PWD=/workdir/src/Export -e DUMP_TABLES \
	-v "$CLONE":/workdir \
	-v "$WORK/ggpk":/workdir/src/Export/ggpk \
	-v "$HERE":/harness:ro \
	${EXTRA_DIR:+-v "$EXTRA_DIR":/extra:ro} \
	${OUT_DIR:+-v "$OUT_DIR":/out} \
	-w /workdir/src/Export \
	"$IMAGE" luajit /harness/export.lua "$@" 2>"$WORK/stderr.log" | tee "$WORK/stdout.log" | grep '^@@'
status=$(grep -c '^@@ .* error ' "$WORK/stdout.log")
# Which files the run wrote (also those that came out unchanged).
(cd "$CLONE" && find src -newer "$WORK/started" -type f ! -path 'src/Export/ggpk/*' | sort) >"$WORK/written.txt"
echo "@@ files written: $(wc -l <"$WORK/written.txt") (list in $WORK/written.txt)"
echo "full output: $WORK/stdout.log and $WORK/stderr.log" >&2
[ "$status" -eq 0 ]
