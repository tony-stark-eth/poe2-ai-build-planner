#!/usr/bin/env node
// Launch-day report: what the new game files say about unique items that the
// PoB2 of the previous version does not know yet, as a draft for a person to
// finish.
//
// usage: node report.mjs --old <PoB2 clone, previous version>
//                        --dump <folder dump.lua wrote from the new game files>
//                        --mods <ModItemExclusive.lua made from the new game files>
//                        [--bases <PoB2 clone whose src/Data/Bases was made from the new files>]
//                        --out <folder outside the repository>
//
// Writes <out>/uniques-report.md (new names with item class and base guess,
// the new mods with text, level and clusters, reworked items) and
// <out>/uniques-draft.lua (one Export/Uniques block per new name: name and
// base guess, the mods to be filled in by from-copy.mjs or by hand).
// Everything written is game data: keep it out of the repository.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { baseCandidates, modPool, reworkedUniques } from "./diff.mjs";
import { guessInput, guessMods } from "./guess.mjs";
import { gameUniques, guessBaseFromVisual, parseBases, parseExportUniques, parseModFile, readJsonl } from "./lib.mjs";

const { values: args } = parseArgs({
  options: {
    old: { type: "string" },
    dump: { type: "string" },
    mods: { type: "string" },
    bases: { type: "string" },
    out: { type: "string" },
  },
});
if (!args.old || !args.dump || !args.mods || !args.out) {
  console.error("usage: node report.mjs --old <clone> --dump <dir> --mods <file> [--bases <clone>] --out <dir>");
  process.exit(2);
}

const oldU = parseExportUniques(args.old);
const oldMods = parseModFile(join(args.old, "src/Data/ModItemExclusive.lua"));
const newMods = parseModFile(args.mods);
const bases = parseBases(args.bases ?? args.old);
const game = gameUniques(args.dump);
const baseItemTypes = readJsonl(join(args.dump, "baseitemtypes.jsonl"));
const rowOf = new Map(readJsonl(join(args.dump, "mods.jsonl")).map((m) => [m.Id, m["#"]]));

const oldNames = new Set(oldU.map((u) => u.name));
const fresh = game.filter((g) => !oldNames.has(g.name));
const pool = modPool({ oldUniques: oldU, oldMods, newMods, rowOf });
const rework = reworkedUniques({ oldUniques: oldU, oldMods, newMods });
const guessed = guessMods({
  fresh,
  oldNames: [...oldNames],
  mods: guessInput({ newMods, modRows: readJsonl(join(args.dump, "mods.jsonl")), pool }),
});

const md = [];
const draft = ["-- Draft entries for src/Export/Uniques, made by scripts/datamine/uniques/report.mjs.", "-- Game data: do not commit.", ""];
md.push("# Unique items: new since the previous PoB2", "");
md.push(`New names in the game files: ${fresh.length}. New mod ids: ${pool.newIds.size}. Known items with changed mods: ${rework.length}.`, "");
md.push("## New names", "", "| Name | Stash | Visual | Base guess | Other bases of the class |", "|---|---|---|---|---|");
for (const g of fresh.sort((a, b) => a.stashType.localeCompare(b.stashType) || a.name.localeCompare(b.name))) {
  const guess = guessBaseFromVisual(g.visual, baseItemTypes);
  const cands = baseCandidates(g.stashType, bases, g.visual);
  md.push(`| ${g.name} | ${g.stashType} | ${g.visual} | ${guess.join(", ") || "?"} | ${guess.length ? "" : cands.length} |`);
  const placed = guessed.byItem.get(g.name) ?? [];
  const sure = placed.filter((p) => p.tier === "name");
  draft.push(
    `-- ${g.stashType}${guess.length ? "" : `; base unknown, ${cands.length > 12 ? `${cands.length} candidates` : `candidates: ${cands.join(", ")}`}`}`,
    "-- mods: run from-copy.mjs on the item's Ctrl+Alt+C text, or poe2db.mjs once poe2db lists the item",
    ...sure.map((p) => `-- sure (${p.why}): ${p.id}`),
    ...placed.filter((p) => p.tier !== "name").map((p) => `-- guessed, not used (${p.why}; 0 of 13 right on 0.5): ${p.id}`),
    ...(sure.length ? ["-- the sure mods may belong to variants of the item and the list is not complete, so they stay outside the block"] : []),
    "[[",
    g.name,
    guess[0] ?? "?",
    "]],",
    "",
  );
}

md.push("", "## New mod ids", "", "Sorted by their row in the Mods table; a blank line separates clusters of special mods (a stat no older mod has), which mostly belong to one item.", "");
const clusterOf = new Map();
pool.clusters.forEach((c, i) => {
  for (const id of c.ids) clusterOf.set(id, i + 1);
});
md.push("| Row | Id | Level | Cluster | Text |", "|---|---|---|---|---|");
for (const id of [...pool.newIds].sort((a, b) => (rowOf.get(a) ?? 1e9) - (rowOf.get(b) ?? 1e9))) {
  const m = newMods.get(id);
  md.push(`| ${rowOf.get(id) ?? ""} | ${id} | ${m.level} | ${clusterOf.get(id) ?? ""} | ${m.lines.join(" / ")} |`);
}

md.push("", "## Known items with changed mods", "");
for (const r of rework) {
  md.push(`- ${r.name} (${r.kind}, ${r.balance ? "numbers" : "wording only"})`);
  for (const id of r.gone) md.push(`  - gone: ${id}`);
  for (const c of r.changed) md.push(`  - ${c.id}: ${c.before.join(" / ")} -> ${c.after.join(" / ")}`);
}
md.push(
  "",
  "Not found this way: an item that gets new mod ids while its old ids stay in the files. Copy the item in game and compare (from-copy.mjs --known).",
);

mkdirSync(args.out, { recursive: true });
writeFileSync(join(args.out, "uniques-report.md"), `${md.join("\n")}\n`);
writeFileSync(join(args.out, "uniques-draft.lua"), `${draft.join("\n")}\n`);
console.log(`wrote ${join(args.out, "uniques-report.md")} and uniques-draft.lua: ${fresh.length} new names, ${pool.newIds.size} new mod ids, ${rework.length} changed items`);
