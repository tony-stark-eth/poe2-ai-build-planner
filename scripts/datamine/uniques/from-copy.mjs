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
import { join } from "node:path";
import { parseArgs } from "node:util";
import { modPool } from "./diff.mjs";
import {
  buildIndex,
  gameUniques,
  grantedSkillMods,
  grantedSkillName,
  lineTemplate,
  makeRank,
  matchLines,
  normaliseItemLine,
  parseBases,
  parseCopyText,
  parseExportUniques,
  parseModFile,
} from "./lib.mjs";

const { values: args, positionals } = parseArgs({
  allowPositionals: true,
  options: { mods: { type: "string" }, old: { type: "string" }, bases: { type: "string" }, dump: { type: "string" } },
});
if (!args.mods || !args.old || positionals.length === 0) {
  console.error("usage: node from-copy.mjs --mods <file> --old <clone> [--bases <clone>] [--dump <dir>] <file> ...");
  process.exit(2);
}

const newMods = parseModFile(args.mods);
const oldU = parseExportUniques(args.old);
const oldMods = parseModFile(join(args.old, "src/Data/ModItemExclusive.lua"));
const bases = parseBases(args.bases ?? args.old);
const otherNames = args.dump ? gameUniques(args.dump).map((g) => g.name) : oldU.map((u) => u.name);
const pool = modPool({ oldUniques: oldU, oldMods, newMods });
const index = buildIndex(newMods);
const known = new Map(oldU.map((u) => [u.name, u]));
const granted = args.dump ? grantedSkillMods(args.dump) : new Map();

function convert(text) {
  const item = parseCopyText(text);
  const base = bases.get(item.base);
  const reqLevel = Number(text.match(/Requires:? Level (\d+)/)?.[1] ?? text.match(/^Level: (\d+)/m)?.[1] ?? Number.NaN);
  const before = known.get(item.name);
  const rank = makeRank({
    ownIds: new Set(before?.mods.map((m) => m.id) ?? []),
    newIds: pool.newIds,
    freeIds: pool.ids,
    ownName: item.name,
    otherNames,
    reqLevel: Number.isNaN(reqLevel) ? null : reqLevel,
  });
  const out = [];
  const notes = [];
  if (item.rarity && !/unique/i.test(item.rarity)) notes.push(`rarity is ${item.rarity}, not Unique`);
  if (!base) notes.push(`base "${item.base}" is not in PoB2's bases`);

  // Implicits: the base's own implicit is implied by the base; others are mods.
  const baseImplicits = (base?.implicit ?? "").split("\n").filter(Boolean).map(lineTemplate);
  const implicitLines = item.implicits.map(normaliseItemLine).filter((l) => !baseImplicits.some((t) => t.re.test(l.text)));
  const implicitMatch = matchLines(implicitLines, index, rank);
  const lines = item.lines.map(normaliseItemLine);
  const match = matchLines(lines, index, rank);

  const render = (pick, from) => {
    const mod = newMods.get(pick.id);
    const given = pick.lines.flatMap((i) => from[i].given);
    const own = mod.lines.flatMap((l) => lineTemplate(l).ranges);
    const pins = given.length === own.length && given.some((g, k) => Math.abs(g[0]) !== Math.abs(own[k][0]) || Math.abs(g[1]) !== Math.abs(own[k][1]));
    const comments = [];
    if (pick.otherText.length) comments.push(`or (other text or range): ${pick.otherText.slice(0, 4).join(", ")}`);
    if (pick.sameText.length) comments.push(`same text: ${pick.sameText.slice(0, 4).join(", ")}`);
    if (!pick.inRange) comments.push("value outside the mod's range");
    if (pins) comments.push("ranges pinned from the copy; check the stat order");
    const pin = pins ? given.map((g) => `[${g[0]},${g[1]}]`).join("") : "";
    return { id: pick.id, text: `${pick.id}${pin}`, comments };
  };
  // Granted skills: the mod that grants the named skill.
  const grantedPicks = [];
  for (const line of item.granted) {
    const ids = [...(granted.get(grantedSkillName(line)) ?? [])].sort(
      (a, b) => rank(newMods.get(a) ?? { id: a }) - rank(newMods.get(b) ?? { id: b }) || (a < b ? -1 : 1),
    );
    if (!ids.length) notes.push(`granted skill without a mod${args.dump ? "" : " (give --dump)"}: ${line}`);
    else grantedPicks.push({ id: ids[0], text: ids[0], comments: ids.length > 1 ? [`or: ${ids.slice(1, 5).join(", ")}`] : [] });
  }
  const implicitPicks = implicitMatch.picks.map((p) => render(p, implicitLines));
  const picks = match.picks.map((p) => render(p, lines));
  out.push("[[", item.name ?? "?", item.base ?? "?");
  if (implicitPicks.length) out.push(`Implicits: ${implicitPicks.length}`);
  // Notes stand outside the block: uModsToText would read any line inside it as item text.
  for (const p of [...implicitPicks, ...grantedPicks, ...picks]) {
    out.push(p.text);
    if (p.comments.length) notes.push(`${p.id}: ${p.comments.join("; ")}`);
  }
  out.push("]],");
  for (const i of implicitMatch.unmatched) notes.push(`implicit without a mod: ${implicitLines[i].text}`);
  for (const i of match.unmatched) notes.push(`line without a mod (flavour text?): ${lines[i].text}`);

  if (before) {
    const was = new Set(before.current.map((m) => m.id));
    const now = new Set([...implicitPicks, ...grantedPicks, ...picks].map((p) => p.id));
    const added = [...now].filter((id) => !was.has(id));
    const removed = [...was].filter((id) => !now.has(id) && newMods.has(id));
    notes.push(
      added.length || removed.length
        ? `known item, mods differ: new ${added.join(", ") || "-"}; no longer seen ${removed.join(", ") || "-"} (a rework, or an equal-text mod)`
        : "known item, same mods as the known entry",
    );
  }
  return [...notes.map((n) => `-- ${n}`), ...out].join("\n");
}

for (const file of positionals) {
  for (const text of readFileSync(file, "utf8").split(/\n={4,}\n/)) {
    if (text.trim()) console.log(`${convert(text)}\n`);
  }
}
