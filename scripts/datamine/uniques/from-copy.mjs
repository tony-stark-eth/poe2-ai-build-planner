#!/usr/bin/env node
// From the text the game copies (Ctrl+Alt+C is best: it shows each roll's
// range; Ctrl+C shows the value only) to an Export/Uniques entry with mod ids.
//
// usage: node from-copy.mjs --mods <ModItemExclusive.lua made from the new game files>
//                           --old <PoB2 clone, previous version>
//                           [--bases <PoB2 clone with the new bases>]
//                           [--dump <folder dump.lua wrote>]   (other unique names)
//                           <file> ...
//
// A file holds one item or several, separated by a line of "====". For an
// item PoB2 already knows, the entry is compared with the known one, which
// shows a rework whose new mod ids the files alone do not reveal.
// The output is game data: keep it out of the repository.

import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { convertItem, loadContext } from "./entry.mjs";
import { parseCopyText } from "./lib.mjs";

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { mods: { type: "string" }, old: { type: "string" }, bases: { type: "string" }, dump: { type: "string" } },
});
if (!args.mods || !args.old || positionals.length === 0) {
  console.error("usage: node from-copy.mjs --mods <file> --old <clone> [--bases <clone>] [--dump <dir>] <file> ...");
  process.exit(2);
}

const ctx = loadContext(args);

function convert(text) {
  const item = parseCopyText(text);
  const reqLevel = Number(text.match(/Requires:? Level (\d+)/)?.[1] ?? text.match(/^Level: (\d+)/m)?.[1] ?? Number.NaN);
  return convertItem({ ...item, reqLevel }, ctx).text;
}

for (const file of positionals) {
  for (const text of readFileSync(file, "utf8").split(/\n={4,}\n/)) {
    if (text.trim()) console.log(`${convert(text)}\n`);
  }
}
