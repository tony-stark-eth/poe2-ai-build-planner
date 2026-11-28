#!/bin/bash
# usage: compare.sh <pob2-clone> [iterations=50] [startup-runs=3]
# Runs the unchanged spikes/pob2-headless/bench.lua under LuaJIT (Docker test image) and under Lua-on-Wasm (Node, Docker),
# checks that both engines compute identical numbers, and prints one table.
set -u
CL=${1:?clone path}; N=${2:-50}; SR=${3:-3}
HERE=$(cd "$(dirname "$0")" && pwd); SP=$(cd "$HERE/../../pob2-headless" && pwd)
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
LJIMG=ghcr.io/pathofbuildingcommunity/pathofbuilding-tests:latest
lj() { # lj <env...> -- <lua script>
  local envs=(); while [ "$1" != -- ]; do envs+=(-e "$1"); shift; done; shift
  docker run --rm --security-opt no-new-privileges -e HOME=/tmp -e CI=true "${envs[@]}" -v "$CL":/workdir:ro -v "$SP":/spike:ro -v "$HERE":/engine:ro -w /workdir/src $LJIMG luajit "$1" 2>&1
}
wa() { "$HERE/run-wasm.sh" "$CL" "$@" 2>&1; }
med() { sort -n | awk '{a[NR]=$1} END{print a[int((NR+1)/2)]}'; }

echo ">> correctness"
lj -- /engine/check.lua | grep '^CHECK' > $T/lj.chk
wa BENCH=/engine/check.lua | grep '^CHECK' > $T/wa.chk
paste -d'|' $T/lj.chk $T/wa.chk | awk -F'|' '{split($1,a,"=");split($2,b,"="); printf "  %-22s luajit=%-20s wasm=%-20s %s\n", a[1], a[2], b[2], ($1==$2?"same":"DIFF")}'
cmp -s $T/lj.chk $T/wa.chk && echo "  => IDENTICAL" || echo "  => MISMATCH"

echo ">> start-up ($SR runs each)"
for i in $(seq $SR); do
  lj MODE=bench ITER=1 -- /spike/bench.lua | grep '^RES start' > $T/ljs.$i
  /usr/bin/time -f "%e" -o $T/waw.$i "$HERE/run-wasm.sh" "$CL" MODE=bench ITER=1 FILELOG= 2>&1 | grep '^RES start' > $T/was.$i
done
for e in lj wa; do
  s=$( [ $e = lj ] && echo ljs || echo was )
  eval "${e}_start=$(cat $T/$s.* | sed 's/.*wall=\([0-9.]*\).*/\1/' | med)"
  eval "${e}_luakb=$(cat $T/$s.1 | sed 's/.*luakb=\([0-9]*\).*/\1/')"
done
wa_proc=$(cat $T/waw.* | med)

echo ">> benchmark real N=$N (2 runs each)"
for i in 1 2; do
  lj MODE=real ITER=$N -- /spike/bench.lua > $T/ljr.$i
  wa MODE=real ITER=$N FILELOG=1 > $T/war.$i
done
g() { grep "$2" "$T/$1" | head -1 | sed "$3"; }
echo
printf "%-34s %12s %12s\n" metric LuaJIT Wasm
for i in 1 2; do
  printf "%-34s %12s %12s\n" "recalc median ms (run $i)" "$(g ljr.$i 'RES recalc' 's/.*wall_med=\([0-9.]*\).*/\1/')" "$(g war.$i 'RES recalc' 's/.*wall_med=\([0-9.]*\).*/\1/')"
  printf "%-34s %12s %12s\n" "search step median ms (run $i)" "$(g ljr.$i 'RES inner_loop' 's/.*wall_med=\([0-9.]*\).*/\1/')" "$(g war.$i 'RES inner_loop' 's/.*wall_med=\([0-9.]*\).*/\1/')"
  ra=$(g ljr.$i 'RES rss_kb' 's/.*after100=\([0-9]*\) after500=\([0-9]*\).*/\1 \2/'); rb=$(g war.$i 'RES rss_kb' 's/.*after100=\([0-9]*\) after500=\([0-9]*\).*/\1 \2/')
  printf "%-34s %12s %12s\n" "RSS growth KB/step (run $i)" "$(echo $ra | awk '{printf "%.0f",($2-$1)/400}')" "$(echo $rb | awk '{printf "%.0f",($2-$1)/400}')"
done
printf "%-34s %12s %12s\n" "start-up s (median of $SR, in-script)" "$(echo "$lj_start" | awk '{printf "%.2f",$1/1000}')" "$(echo "$wa_start" | awk '{printf "%.2f",$1/1000}')"
printf "%-34s %12s %12s\n" "Lua heap after start-up MB" "$(echo $lj_luakb | awk '{printf "%.0f",$1/1024}')" "$(echo $wa_luakb | awk '{printf "%.0f",$1/1024}')"
printf "%-34s %12s %12s\n" "whole process start-up s (wasm)" "-" "$wa_proc"
printf "%-34s %12s %12s\n" "RSS start-of-bench MB" "$(g ljr.1 'RES rss_kb' 's/.*start=\([0-9]*\).*/\1/' | awk '{printf "%.0f",$1/1024}')" "$(g war.1 'RES rss_kb' 's/.*start=\([0-9]*\).*/\1/' | awk '{printf "%.0f",$1/1024}')"
echo; echo "Wasm peak memory / opened files:"; grep -E '^(WASM|FILES (count|images))' $T/war.1
echo; echo "Last 10 lines of final Wasm run:"; grep -E '^(RES|WASM|FILES)' $T/war.2 | tail -10
