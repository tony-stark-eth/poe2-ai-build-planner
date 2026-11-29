#!/usr/bin/env node
// Usage: scripts/assistant-digest.mjs <file.jsonl> [characters of each text shown, default 400]
// Prints one assistant run (the stream-json transcript scripts/assistant-ask.sh writes) in short: every tool call in
// order with its input and the size and head of its answer, what the assistant said in between, then turns, duration,
// cost and the final answer in full. The seconds per call are in the bridge's requests.log.
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) {
  console.error("usage: assistant-digest.mjs <file.jsonl> [characters]");
  process.exit(2);
}
const shown = Number(process.argv[3] ?? "400");
const short = (text, n) => text.replace(/\s+/g, " ").slice(0, n);
let calls = 0;
let errors = 0;

for (const line of readFileSync(file, "utf8").split("\n")) {
  let m;
  try {
    m = JSON.parse(line);
  } catch {
    continue;
  }
  if (m.type === "assistant") {
    for (const c of m.message?.content ?? []) {
      if (c.type === "tool_use") {
        calls += 1;
        console.log(`CALL ${calls} ${c.name.split("__").pop()} ${short(JSON.stringify(c.input), 300)}`);
      } else if (c.type === "text" && c.text.trim() !== "") {
        console.log(`SAYS ${short(c.text, shown)}`);
      }
    }
  } else if (m.type === "user") {
    for (const c of Array.isArray(m.message?.content) ? m.message.content : []) {
      if (c?.type !== "tool_result") continue;
      const body = c.content;
      const text =
        typeof body === "string" ? body : (body ?? []).map((part) => (typeof part?.text === "string" ? part.text : "")).join(" ");
      if (c.is_error) errors += 1;
      console.log(`  -> ${c.is_error ? "ERROR " : ""}${text.length} chars: ${short(text, 260)}`);
    }
  } else if (m.type === "result") {
    console.log(
      `RESULT calls ${calls}, tool errors ${errors}, turns ${m.num_turns}, seconds ${Math.round((m.duration_ms ?? 0) / 1000)}, cost USD ${m.total_cost_usd}`,
    );
    console.log(m.result ?? "");
  }
}
