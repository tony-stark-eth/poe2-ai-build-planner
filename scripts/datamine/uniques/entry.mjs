// From an item's lines (as parseCopyText gives them, from the game's copy or
// from another source written the same way) to an Export/Uniques entry with
// mod ids. Shared by from-copy.mjs and poe2db.mjs.

import { join } from "node:path";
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
  parseExportUniques,
  parseModFile,
} from "./lib.mjs";

// Reads what every conversion needs: the new mod file, the previous PoB2
// (known items and the pool of new mods), the bases and, with a dump, the
// other unique names and the granted-skill table.
export function loadContext({ mods, old, bases, dump }) {
  const newMods = parseModFile(mods);
  const oldU = parseExportUniques(old);
  const oldMods = parseModFile(join(old, "src/Data/ModItemExclusive.lua"));
  return {
    newMods,
    pool: modPool({ oldUniques: oldU, oldMods, newMods }),
    index: buildIndex(newMods),
    bases: parseBases(bases ?? old),
    known: new Map(oldU.map((u) => [u.name, u])),
    otherNames: dump ? gameUniques(dump).map((g) => g.name) : oldU.map((u) => u.name),
    granted: dump ? grantedSkillMods(dump) : new Map(),
    hasDump: Boolean(dump),
  };
}

// Where several bases share the item's base name (PoB2 since upstream #2652),
// the one PoB2's Item:ResolveBaseCandidate would take: per base implicit line
// +1 when the item shows it (implicit and granted lines) and -1 when not, +1
// when the base's level equals the item's required level and -1 when it is
// higher. Best score wins; ties keep the earlier variant (PoB2's default
// order). PoB2's uModsToText names the base of an Export/Uniques entry by name
// only and takes a base of its own choosing, so the note asks for a check.
// Returns { base, note }.
export function pickBase(base, item) {
  if (!base?.variants) return { base, note: null };
  const have = [...(item.implicits ?? []), ...(item.granted ?? [])].map((l) => normaliseItemLine(l).text);
  const level = Number.isFinite(item.reqLevel) ? item.reqLevel : null;
  const score = (b) => {
    let n = 0;
    for (const line of (b.implicit ?? "").split("\n").filter(Boolean)) n += have.some((h) => lineTemplate(line).re.test(h)) ? 1 : -1;
    const own = b.reqLevel || 1;
    if (level !== null) n += own === level ? 1 : own > level ? -1 : 0;
    return n;
  };
  const scored = base.variants.map((b) => ({ b, n: score(b) }));
  const top = Math.max(...scored.map((s) => s.n));
  const best = scored.filter((s) => s.n === top).map((s) => s.b);
  const shared = `base "${base.name}" is shared by ${base.variants.length} bases in PoB2`;
  const check = "uModsToText picks a base by name, check the implicits it adds";
  if (best.length > 1) return { base: best[0], note: `${shared}; ${best.length} fit equally (${best.map((b) => b.id).join(", ")}), took ${best[0].id}; ${check}` };
  return { base: best[0], note: `${shared}; the item fits ${best[0].id}; ${check}` };
}

// item: { name, base, rarity, reqLevel (number or null), implicits, lines,
// granted } with raw lines. Returns { text (notes and the block), ids, unmatched }.
export function convertItem(item, ctx) {
  const { newMods, pool, index, bases, known, otherNames, granted } = ctx;
  const { base, note: baseNote } = pickBase(bases.get(item.base), item);
  const reqLevel = Number.isFinite(item.reqLevel) ? item.reqLevel : null;
  const before = known.get(item.name);
  const rank = makeRank({
    ownIds: new Set(before?.mods.map((m) => m.id) ?? []),
    newIds: pool.newIds,
    freeIds: pool.ids,
    ownName: item.name,
    otherNames,
    reqLevel,
  });
  const out = [];
  const notes = [];
  if (item.rarity && !/unique/i.test(item.rarity)) notes.push(`rarity is ${item.rarity}, not Unique`);
  if (!base) notes.push(`base "${item.base}" is not in PoB2's bases`);
  if (baseNote) notes.push(baseNote);

  // Implicits: the base's own implicit is implied by the base; others are mods.
  const baseImplicits = (base?.implicit ?? "").split("\n").filter(Boolean).map(lineTemplate);
  // A line is the base's when its text fits and, where the item shows ranges,
  // they are the base's ranges; a unique implicit with other ranges is a mod.
  const sameRanges = (t, l) =>
    !l.given.length || (l.given.length === t.ranges.length && l.given.every((g, k) => Math.abs(g[0]) === Math.abs(t.ranges[k][0]) && Math.abs(g[1]) === Math.abs(t.ranges[k][1])));
  const implicitLines = item.implicits.map(normaliseItemLine).filter((l) => !baseImplicits.some((t) => t.re.test(l.text) && sameRanges(t, l)));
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
    return { id: pick.id, ranges: pins ? given : null, text: `${pick.id}${pin}`, comments };
  };
  // Granted skills: the mod that grants the named skill.
  const grantedPicks = [];
  // A skill the base grants comes with the base (wands, staves); a skill a
  // text line already names (a trigger) is picked once.
  const baseSkills = new Set(
    (base?.implicit ?? "")
      .split("\n")
      .map(grantedSkillName)
      .filter(Boolean),
  );
  const textIds = new Set([...implicitMatch.picks, ...match.picks].map((p) => p.id));
  for (const line of item.granted) {
    if (baseSkills.has(grantedSkillName(line))) continue;
    const ids = [...(granted.get(grantedSkillName(line)) ?? [])].sort(
      (a, b) => rank(newMods.get(a) ?? { id: a }) - rank(newMods.get(b) ?? { id: b }) || (a < b ? -1 : 1),
    );
    if (ids.some((id) => textIds.has(id))) continue;
    if (!ids.length) notes.push(`granted skill without a mod${ctx.hasDump ? "" : " (give --dump)"}: ${line}`);
    else grantedPicks.push({ id: ids[0], ranges: null, text: ids[0], comments: ids.length > 1 ? [`or: ${ids.slice(1, 5).join(", ")}`] : [] });
  }
  const implicitPicks = implicitMatch.picks.map((p) => render(p, implicitLines));
  const picks = match.picks.map((p) => render(p, lines));
  out.push("[[", item.name ?? "?", item.base ?? "?");
  if (implicitPicks.length) out.push(`Implicits: ${implicitPicks.length}`);
  // Notes stand outside the block: uModsToText would read any line inside it as item text.
  const all = [...implicitPicks, ...grantedPicks, ...picks];
  for (const p of all) {
    out.push(p.text);
    if (p.comments.length) notes.push(`${p.id}: ${p.comments.join("; ")}`);
  }
  out.push("]],");
  const unmatched = [];
  for (const i of implicitMatch.unmatched) {
    notes.push(`implicit without a mod: ${implicitLines[i].text}`);
    unmatched.push(implicitLines[i].text);
  }
  for (const i of match.unmatched) {
    notes.push(`line without a mod (flavour text?): ${lines[i].text}`);
    unmatched.push(lines[i].text);
  }

  if (before) {
    const was = new Set(before.current.map((m) => m.id));
    const now = new Set(all.map((p) => p.id));
    const added = [...now].filter((id) => !was.has(id));
    const removed = [...was].filter((id) => !now.has(id) && newMods.has(id));
    notes.push(
      added.length || removed.length
        ? `known item, mods differ: new ${added.join(", ") || "-"}; no longer seen ${removed.join(", ") || "-"} (a rework, or an equal-text mod)`
        : "known item, same mods as the known entry",
    );
  }
  return { text: [...notes.map((n) => `-- ${n}`), ...out].join("\n"), picks: all, unmatched };
}
