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
#                           "Run All" order. /harness/<file>.lua runs a script
#                           of this folder instead (gem-templates.lua).
#
#                           A name that starts with "/extra/" is a script of
#                           our own, read from the folder EXTRA.
#
# Scripts that load images (passivetree, assets) ask for files that depend on
# the data: the first run lists them in <work>/asked.txt (every file a script
# asked bun_extract_file for, also those already there); extract them from the
# installed game with bun_extract_file into the game file folder and run
# again. texture.lua stands in for SimpleGraphic's Texture (DDS load, stack,
# save as .dds.zst) and mathfix.lua makes sin, cos and atan2 correctly rounded;
# with both, passivetree and assets reproduce PoB2's committed tree.lua,
# tree.json, sprite sheets and Assets files byte for byte (0.5.5.10 files, 601768bd1;
# checked against files extracted from the installed game, 2026-12-08).
# The orbit line PNGs come from GIMP and NVIDIA's texture tools, which the
# exporter only calls on Windows: they are not made here.
#
# Environment: POBX_* (passed on to the scripts), WORK (a folder for the copy of the game files and the log;
# default: a new folder under ${TMPDIR:-/tmp}), IMAGE (default PoB2's test image),
# EXTRA (a folder of own scripts, mounted read-only at /extra), OUT (a folder
# own scripts may write to, mounted at /out), ZSTD_DIR (where zstd 1.5.7 is
# built once; default in WORK; needs curl).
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

# The tree's sprite sheets are compressed with ZSTD_compress as SimpleGraphic
# does; its zstd (1.5.7, from vcpkg) gives PoB2's committed bytes, the image's
# own 1.5.5 does not. Build it once into $ZSTD_DIR (default: in WORK).
ZSTD_VERSION=1.5.7
ZSTD_SHA256=eb33e51f49a15e023950cd7825ca74a4a2b43db8354825ac24fc1b7ee09e6fa3
ZSTD_DIR=${ZSTD_DIR:-$WORK/zstd-$ZSTD_VERSION}
if [ ! -f "$ZSTD_DIR/lib/libzstd.so.$ZSTD_VERSION" ]; then
	mkdir -p "$ZSTD_DIR"
	tarball="$ZSTD_DIR.tar.gz"
	curl -fsSL -o "$tarball" "https://github.com/facebook/zstd/releases/download/v$ZSTD_VERSION/zstd-$ZSTD_VERSION.tar.gz"
	echo "$ZSTD_SHA256  $tarball" | sha256sum -c - >/dev/null || { echo "zstd tarball checksum mismatch" >&2; exit 2; }
	tar -xzf "$tarball" -C "$ZSTD_DIR" --strip-components=1
	rm "$tarball"
	flock "${XDG_RUNTIME_DIR:-$HOME/.cache}/poe2-planner-docker.lock" docker run --rm --memory="${PLANNER_DOCKER_MEMORY:-6g}" --memory-swap="${PLANNER_DOCKER_MEMORY:-6g}" --security-opt no-new-privileges --user "$(id -u):$(id -g)" \
		-v "$ZSTD_DIR":/zstd -w /zstd/lib "$IMAGE" make -s -j4 lib-release >/dev/null
fi

touch "$WORK/started"
sleep 1
set +e
# Variables named POBX_* reach the scripts (our own scripts read their options there).
env | grep '^POBX_' >"$WORK/env" || true
flock "${XDG_RUNTIME_DIR:-$HOME/.cache}/poe2-planner-docker.lock" docker run --rm --memory="${PLANNER_DOCKER_MEMORY:-6g}" --memory-swap="${PLANNER_DOCKER_MEMORY:-6g}" --security-opt no-new-privileges \
	--user "$(id -u):$(id -g)" \
	--env-file "$WORK/env" \
	-e HOME=/tmp -e PWD=/workdir/src/Export -e DUMP_TABLES \
	-v "$CLONE":/workdir \
	-v "$WORK/ggpk":/workdir/src/Export/ggpk \
	-v "$HERE":/harness:ro \
	${EXTRA_DIR:+-v "$EXTRA_DIR":/extra:ro} \
	${OUT_DIR:+-v "$OUT_DIR":/out} \
	-v "$ZSTD_DIR/lib":/zstd:ro -e PLANNER_ZSTD_LIB=/zstd/libzstd.so.$ZSTD_VERSION \
	-w /workdir/src/Export \
	"$IMAGE" luajit /harness/export.lua "$@" 2>"$WORK/stderr.log" | tee "$WORK/stdout.log" |
	grep '^@@' | grep -v '^@@ not extracted, asked for: ' || true
status=$(grep -c '^@@ .* error ' "$WORK/stdout.log")
# Which files the run wrote (also those that came out unchanged).
(cd "$CLONE" && find src -newer "$WORK/started" -type f ! -path 'src/Export/ggpk/*' | sort) >"$WORK/written.txt"
echo "@@ files written: $(wc -l <"$WORK/written.txt") (list in $WORK/written.txt)"
# The files the scripts asked bun_extract_file for, as a list for extract-files.
sed -n 's/^@@ not extracted, asked for: file //p' "$WORK/stdout.log" | sort -u >"$WORK/asked.txt"
if grep -q '^@@ not extracted, asked for: regex ' "$WORK/stdout.log"; then
	echo "@@ some files were asked for by pattern; see the 'regex' lines in $WORK/stdout.log"
fi
echo "@@ files asked for: $(wc -l <"$WORK/asked.txt") (list in $WORK/asked.txt)"
echo "full output: $WORK/stdout.log and $WORK/stderr.log" >&2
[ "$status" -eq 0 ]
