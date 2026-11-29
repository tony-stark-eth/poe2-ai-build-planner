#!/usr/bin/env bash
# Usage: scripts/assistant-ask.sh <out-dir> <name> <model> <effort> <prompt>
# One real assistant run (Claude Code, non-interactive) against the running acceptance bridge (app/build.sh assistant-bridge).
# <out-dir> is the bridge's E2E_OUT: it holds client.json (with the access token; this script never prints it).
# The transcript goes to <out-dir>/<name>.jsonl, errors to <out-dir>/<name>.err. The assistant gets the planner's tools only.
set -uo pipefail
if [ "$#" -ne 5 ]; then
  echo "usage: $0 <out-dir> <name> <model> <effort> <prompt>" >&2
  exit 2
fi
OUT=$(realpath "$1")
NAME=$2
MODEL=$3
EFFORT=$4
PROMPT=$5
if [ ! -f "$OUT/client.json" ] || [ ! -f "$OUT/ready" ]; then
  echo "the bridge is not ready: $OUT/client.json or $OUT/ready is missing" >&2
  exit 1
fi
cd "$OUT" || exit 1
# A run started from inside another Claude Code session must not inherit its markers.
env -u CLAUDECODE -u CLAUDE_CODE_ENTRYPOINT claude -p "$PROMPT" \
  --mcp-config "$OUT/client.json" --strict-mcp-config \
  --model "$MODEL" --effort "$EFFORT" --max-turns 80 \
  --output-format stream-json --verbose \
  --allowedTools "mcp__poe2-planner" \
  --disallowedTools "Bash,Read,Write,Edit,NotebookEdit,WebSearch,WebFetch,Agent,Task,Glob,Grep" \
  > "$OUT/$NAME.jsonl" 2> "$OUT/$NAME.err"
echo "exit $?"
