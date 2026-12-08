#!/usr/bin/env node
// Measures entries made from poe2db's overview against a PoB2 version as the
// truth, the way measure.mjs measures entries made from a copy.
//
// usage: node measure-poe2db.mjs --cache <poe2db cache> --old <PoB2 clone, previous version>
//                                --truth <PoB2 clone of the version poe2db shows>
//                                --dump <folder dump.lua wrote> [--mods <ModItemExclusive.lua>]
//
// Reads the cached overview only (fetches nothing). Prints numbers only, no
// names, so the output can go into a plan.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { convertItem, loadContext } from "./entry.mjs";
import { grantedSkillMods, lineTemplate, parseExportUniques } from "./lib.mjs";
import { OVERVIEW, parseUniqueOverview } from "./poe2db.mjs";
import { cacheName } from "./poe2db-fetch.mjs";

const { values: args } = parseArgs({
  options: { cache: { type: "string" }, old: { type: "string" }, truth: { type: "string" }, dump: { type: "string" }, mods: { type: "string" } },
});
if (!args.cache || !args.old || !args.truth || !args.dump) {
  console.error("usage: node measure-poe2db.mjs --cache <dir> --old <clone> --truth <clone> --dump <dir> [--mods <file>]");
  process.exit(2);
}
const pct = (a, b) => `${a}/${b} (${b ? ((100 * a) / b).toFixed(1) : "0"} %)`;

const ctx = loadContext({ mods: args.mods ?? join(args.truth, "src/Data/ModItemExclusive.lua"), old: args.old, bases: args.truth, dump: args.dump });
const { newMods } = ctx;
const truth = parseExportUniques(args.truth);
const truthBy = new Map(truth.map((u) => [u.name, u]));
const grantedIds = new Set([...grantedSkillMods(args.dump).values()].flat());
const items = parseUniqueOverview(readFileSync(join(args.cache, cacheName(OVERVIEW)), "utf8"));
const data = items.filter((i) => i.source === "data");

console.log("A. what the overview holds");
console.log(`  items: ${items.length}; poe2db's own: ${data.length}; taken from announcements of a coming version: ${items.length - data.length}`);
console.log(`  own items PoB2 knows: ${pct(data.filter((i) => truthBy.has(i.name)).length, data.length)}; PoB2 items on the overview: ${pct(truth.filter((u) => data.some((i) => i.name === u.name)).length, truth.length)}`);
console.log(`  items with internal text (a "[...]" placeholder or a stat id): ${data.filter((i) => i.raw.length).length}, lines ${data.reduce((n, i) => n + i.raw.length, 0)}`);
console.log(`  items shown corrupted: ${data.filter((i) => i.corrupted).length}`);

// The text of a mod with the ranges that apply (the entry's pins or the mod's own).
const textOf = (id, ranges) => {
  const mod = newMods.get(id);
  if (!mod) return `?${id}`;
  let k = 0;
  return mod.lines
    .map((line) => {
      const own = lineTemplate(line).ranges;
      let j = 0;
      return line.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (m) => {
        const r = ranges ? ranges[k] : own[j];
        k++;
        j++;
        return r ? `(${Math.abs(r[0])}-${Math.abs(r[1])})` : m;
      });
    })
    .join("\n");
};
const plainText = (id) => newMods.get(id)?.lines.join("\n") ?? `?${id}`;
const sorted = (a) => JSON.stringify([...a].sort());

function score(list) {
  const s = { n: 0, ids: 0, text: 0, textRanges: 0, mods: 0, right: 0, rightText: 0, missing: 0, wrong: 0, unmatched: 0, otherVariant: 0, noRange: 0, implicitsSame: 0, withImplicits: 0, granted: 0, grantedRight: 0, grantedExtra: 0 };
  for (const item of list) {
    const u = truthBy.get(item.name);
    const want = u.current.filter((m) => newMods.has(m.id));
    const got = convertItem(item, ctx);
    s.n++;
    s.unmatched += got.unmatched.length;
    // Mods without stat text (granted skills) are counted apart, as measure.mjs does.
    const grantedWant = u.current.filter((m) => !newMods.has(m.id) && grantedIds.has(m.id)).map((m) => m.id);
    const grantedGot = got.picks.filter((p) => !newMods.has(p.id)).map((p) => p.id);
    s.granted += grantedWant.length;
    s.grantedRight += grantedWant.filter((id) => grantedGot.includes(id)).length;
    s.grantedExtra += grantedGot.filter((id) => !grantedWant.includes(id)).length;
    const picks = got.picks.filter((p) => newMods.has(p.id));
    const wantIds = want.map((m) => m.id);
    const gotIds = picks.map((p) => p.id);
    if (sorted(wantIds) === sorted(gotIds)) s.ids++;
    if (sorted(wantIds.map(plainText)) === sorted(gotIds.map(plainText))) s.text++;
    const wantFull = want.map((m) => textOf(m.id, m.ranges));
    const gotFull = picks.map((p) => textOf(p.id, p.ranges));
    if (sorted(wantFull) === sorted(gotFull)) s.textRanges++;
    else if (u.variants.length > 1) {
      // Does it equal an older variant instead?
      for (let v = 1; v < u.variants.length; v++) {
        const old = u.mods.filter((m) => (m.variants === null || m.variants.includes(v)) && newMods.has(m.id));
        if (sorted(old.map((m) => textOf(m.id, m.ranges))) === sorted(gotFull)) {
          s.otherVariant++;
          break;
        }
      }
    }
    const left = [...gotFull];
    const leftPlain = picks.map((p) => plainText(p.id));
    for (const m of want) {
      s.mods++;
      const k = left.indexOf(textOf(m.id, m.ranges));
      if (k >= 0) {
        s.right++;
        left.splice(k, 1);
      } else s.missing++;
      const j = leftPlain.indexOf(plainText(m.id));
      if (j >= 0) {
        s.rightText++;
        leftPlain.splice(j, 1);
      }
    }
    s.wrong += left.length;
    // A mod with a range whose poe2db line shows a single value.
    for (const m of want) {
      const own = newMods.get(m.id).lines.flatMap((l) => lineTemplate(l).ranges).filter((r) => r[0] !== r[1]);
      const pinned = (m.ranges ?? []).filter((r) => r[0] !== r[1]);
      if ((m.ranges ? pinned : own).length && !gotFull.includes(textOf(m.id, m.ranges)) && gotIds.includes(m.id)) s.noRange++;
    }
    const implicits = Number(u.specs.find((x) => x.startsWith("Implicits:"))?.slice(10) ?? 0);
    if (implicits) {
      s.withImplicits++;
      const gotImpl = Number(got.text.match(/^Implicits: (\d+)$/m)?.[1] ?? 0);
      if (gotImpl === implicits) s.implicitsSame++;
    }
  }
  return s;
}

const known = new Set(parseExportUniques(args.old).map((u) => u.name));
const inTruth = data.filter((i) => truthBy.has(i.name));
console.log("B. entries from poe2db against the truth (mods of the current variant)");
for (const [label, list] of [
  ["all items poe2db and PoB2 both hold", inTruth],
  ["items new since the previous PoB2", inTruth.filter((i) => !known.has(i.name))],
  ["items with variants in PoB2", inTruth.filter((i) => truthBy.get(i.name).variants.length > 1)],
]) {
  const s = score(list);
  console.log(`  ${label}: ${s.n}`);
  console.log(`    items: same ids ${pct(s.ids, s.n)}, same mod texts ${pct(s.text, s.n)}, same texts and ranges ${pct(s.textRanges, s.n)}; equal to an older variant instead: ${s.otherVariant}`);
  console.log(`    mods: right (text and range) ${pct(s.right, s.mods)}, right text ${pct(s.rightText, s.mods)}, missing ${s.missing}, extra ${s.wrong}; lines without a mod ${s.unmatched}`);
  console.log(`    mods with a range whose id was found but whose range differs: ${s.noRange}; items with implicit mods: ${s.withImplicits}, same count ${s.implicitsSame}`);
  console.log(`    granted skills: ${pct(s.grantedRight, s.granted)} right, ${s.grantedExtra} extra`);
}
