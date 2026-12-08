#!/usr/bin/env node
// Writes the two file lists Path of Building 2's own exporter needs, read from its code
// (GGPKClass:GetNeededFiles in src/Export/Classes/GGPKData.lua), so that poe2-datamine.ps1 -PobLists
// extracts exactly what that PoB2 commit's export scripts open.
//
//   node scripts/datamine/pob-file-lists.mjs <PoB2 clone> <out dir>
//
// pob-files.txt: plain paths (the .dat files with "c64" added, the .it files), lower case like PoB2 writes them.
// pob-regex.txt: the regexes for the stat descriptions and the .ot files.
// The lists hold file names only, no game data.
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [clone, out] = process.argv.slice(2);
if (!clone || !out) {
  console.error("usage: pob-file-lists.mjs <PoB2 clone> <out dir>");
  process.exit(2);
}
const src = readFileSync(join(clone, "src/Export/Classes/GGPKData.lua"), "utf8");
const at = src.indexOf("function GGPKClass:GetNeededFiles");
if (at < 0) throw new Error("GetNeededFiles not found: the exporter changed, read GGPKData.lua");
const body = src.slice(at);

function block(name) {
  const m = body.match(new RegExp(`local ${name} = \\{([\\s\\S]*?)\\n\\t\\}`));
  if (!m) throw new Error(`list ${name} not found in GetNeededFiles`);
  // Lua strings in double quotes; "\\" in Lua source is one backslash.
  return [...m[1].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => x[1].replace(/\\\\/g, "\\"));
}

const dat = block("datFiles").map((f) => `${f}c64`);
const it = block("itFiles");
const regex = [...block("csdFiles"), ...block("otFiles")];
if (dat.length === 0 || regex.length === 0) throw new Error("empty list: the exporter changed");

mkdirSync(out, { recursive: true });
writeFileSync(join(out, "pob-files.txt"), `${[...dat, ...it].map((s) => s.toLowerCase()).join("\n")}\n`);
writeFileSync(join(out, "pob-regex.txt"), `${regex.map((s) => s.toLowerCase()).join("\n")}\n`);
console.log(`pob-files.txt: ${dat.length} dat, ${it.length} it; pob-regex.txt: ${regex.length} patterns`);
