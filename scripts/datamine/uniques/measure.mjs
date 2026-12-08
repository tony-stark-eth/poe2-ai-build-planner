#!/usr/bin/env node
// Measures what the generator gets right, with a PoB2 version as the truth.
//
// usage: node measure.mjs --old <PoB2 clone, previous game version>
//                         --new <PoB2 clone, new game version>
//                         --dump <folder dump.lua wrote from the new game files>
//                         [--mods <ModItemExclusive.lua made from the new game files>]
//
// --new is only the truth here (its Export/Uniques); its Data/ModItemExclusive.lua
// stands in for the mod file of the new game files unless --mods is given.
// Prints numbers only, no names, so the output can go into a plan.

import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  buildIndex,
  gameUniques,
  guessBaseFromVisual,
  matchLines,
  normaliseItemLine,
  parseBases,
  parseExportUniques,
  parseModFile,
  grantedSkillMods,
  makeRank,
  readJsonl,
  requiredLevel,
} from "./lib.mjs";
import { modPool, reworkedUniques } from "./diff.mjs";
import { guessInput, guessMods } from "./guess.mjs";

const { values: args } = parseArgs({
  options: { old: { type: "string" }, new: { type: "string" }, dump: { type: "string" }, mods: { type: "string" } },
});
if (!args.old || !args.new || !args.dump) {
  console.error("usage: node measure.mjs --old <clone> --new <clone> --dump <dir> [--mods <file>]");
  process.exit(2);
}

const pct = (a, b) => `${a}/${b} (${b ? ((100 * a) / b).toFixed(1) : "0"} %)`;

const oldU = parseExportUniques(args.old);
const newU = parseExportUniques(args.new);
const oldMods = parseModFile(join(args.old, "src/Data/ModItemExclusive.lua"));
const newMods = parseModFile(args.mods ?? join(args.new, "src/Data/ModItemExclusive.lua"));
const bases = parseBases(args.new);
const game = gameUniques(args.dump);
const baseItemTypes = readJsonl(join(args.dump, "baseitemtypes.jsonl"));

// A. Names
const gameNames = new Set(game.map((g) => g.name));
const truthNames = new Set(newU.map((u) => u.name));
console.log("A. names");
console.log(`  PoB2 names found in the game files: ${pct([...truthNames].filter((n) => gameNames.has(n)).length, truthNames.size)}`);
console.log(`  game names without a PoB2 entry: ${[...gameNames].filter((n) => !truthNames.has(n)).length}`);

// B. Base guess from the visual identity
const byName = new Map(game.map((g) => [g.name, g]));
let ok = 0;
let wrong = 0;
let none = 0;
const perKind = new Map();
for (const u of newU) {
  const g = byName.get(u.name);
  const guess = g ? guessBaseFromVisual(g.visual, baseItemTypes) : [];
  const k = perKind.get(u.kind) ?? { ok: 0, wrong: 0, none: 0 };
  if (!guess.length) {
    none++;
    k.none++;
  } else if (guess[0] === u.base) {
    ok++;
    k.ok++;
  } else {
    wrong++;
    k.wrong++;
  }
  perKind.set(u.kind, k);
}
console.log("B. base from the visual identity (all PoB2 uniques)");
console.log(`  right ${pct(ok, newU.length)}, wrong ${pct(wrong, newU.length)}, no guess ${pct(none, newU.length)}`);
console.log(`  right when guessed: ${pct(ok, ok + wrong)}`);
console.log(
  `  per kind (right/wrong/none): ${[...perKind]
    .sort()
    .map(([k, v]) => `${k} ${v.ok}/${v.wrong}/${v.none}`)
    .join(", ")}`,
);

// C. New names against the previous version
const oldNames = new Set(oldU.map((u) => u.name));
const newNames = game.filter((g) => !oldNames.has(g.name)).map((g) => g.name);
const truthNew = newU.filter((u) => !oldNames.has(u.name));
console.log("C. new unique items since the previous version");
console.log(`  game names not in the previous PoB2: ${newNames.length}; of them in the new PoB2: ${pct(truthNew.filter((u) => newNames.includes(u.name)).length, truthNew.length)}`);

// D. The pool of new mods
const rowOf = new Map(readJsonl(join(args.dump, "mods.jsonl")).map((m) => [m.Id, m["#"]]));
const pool = modPool({ oldUniques: oldU, oldMods, newMods, rowOf });
const truthMods = new Set(truthNew.flatMap((u) => u.current.map((m) => m.id)));
const inPool = [...truthMods].filter((id) => pool.ids.has(id)).length;
console.log("D. mods of the new unique items");
console.log(`  mods (current variant) of the new unique items: ${truthMods.size}`);
console.log(`  in the pool (new ids + old ids no unique used): ${pct(inPool, truthMods.size)}; pool size ${pool.ids.size} (new ids ${pool.newIds.size})`);
const reused = [...truthMods].filter((id) => !pool.ids.has(id));
const usedBefore = new Set(oldU.flatMap((u) => u.mods.map((m) => m.id)));
console.log(`  not in the pool: ${reused.length}, of them used by an older unique item: ${reused.filter((id) => usedBefore.has(id)).length}`);
console.log(`  share of the pool that belongs to the new PoB2 unique items: ${pct([...pool.ids].filter((id) => truthMods.has(id)).length, pool.ids.size)}`);
// Clusters of special mods
let pure = 0;
let mixed = 0;
let single = 0;
const owner = new Map();
for (const u of truthNew) for (const m of u.current) if (!owner.has(m.id)) owner.set(m.id, u.name);
for (const c of pool.clusters) {
  const owners = new Set(c.ids.filter((id) => owner.has(id)).map((id) => owner.get(id)));
  if (owners.size === 0) continue;
  if (c.ids.length === 1) single++;
  else if (owners.size === 1) pure++;
  else mixed++;
}
console.log(`  clusters of adjacent special mods with an owner: ${pure} of one item, ${mixed} mixed, ${single} single mods`);

// E. Reworked unique items
const rework = reworkedUniques({ oldUniques: oldU, oldMods, newMods });
const oldByName = new Map(oldU.map((u) => [u.name, u]));
// PoB2 records a balance change as a new variant ("Pre <version>") of the entry.
const truthRework = new Set(
  newU.filter((u) => oldByName.has(u.name) && u.variants.length > oldByName.get(u.name).variants.length).map((u) => u.name),
);
const found = new Set(rework.filter((r) => r.balance).map((r) => r.name));
const hit = [...found].filter((n) => truthRework.has(n)).length;
console.log("E. reworked unique items (a new variant in PoB2 between the versions)");
console.log(`  flagged for wording only: ${rework.filter((r) => !r.balance).length}`);
console.log(`  reworked in PoB2: ${truthRework.size}; flagged by a changed or missing mod: ${found.size}; flagged and reworked: ${hit}`);
console.log(`  found: ${pct(hit, truthRework.size)}; right when flagged: ${pct(hit, found.size)}`);

// F. From an item's text to mod ids (simulated copy text)
let seed = 12345;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2 ** 31;
  return seed / 2 ** 31;
};
function roll([a, b]) {
  const lo = Math.min(a, b);
  const hi = Math.max(a, b);
  const dec = String(a).includes(".") || String(b).includes(".");
  const v = lo + rand() * (hi - lo);
  return dec ? Math.round(v * 10) / 10 : Math.round(v);
}
function itemLinesOf(u, advanced) {
  const lines = [];
  for (const m of u.current) {
    const mod = newMods.get(m.id);
    if (!mod) continue;
    let slot = 0;
    for (const text of mod.lines) {
      lines.push(
        text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, a, b) => {
          const r = m.ranges?.[slot] ?? [Number(a), Number(b)];
          slot++;
          const v = Math.abs(roll(r));
          return advanced ? `${v}(${Math.abs(r[0])}-${Math.abs(r[1])})` : `${v}`;
        }),
      );
    }
  }
  return lines.map(normaliseItemLine);
}
const index = buildIndex(newMods);
const textOf = (id) => newMods.get(id)?.lines.join("\n");
function score(list, rankFor, advanced) {
  let exact = 0;
  let same = 0;
  let modsRight = 0;
  let modsSame = 0;
  let modsAll = 0;
  let unmatched = 0;
  let choices = 0;
  for (const u of list) {
    const want = u.current.filter((m) => newMods.has(m.id)).map((m) => m.id);
    const got = matchLines(itemLinesOf(u, advanced), index, rankFor(u));
    const ids = got.picks.map((p) => p.id);
    unmatched += got.unmatched.length;
    choices += got.picks.filter((p) => p.otherText.length).length;
    const w = [...want].sort();
    const g = [...ids].sort();
    if (JSON.stringify(w) === JSON.stringify(g)) exact++;
    if (JSON.stringify(w.map(textOf).sort()) === JSON.stringify(g.map(textOf).sort())) same++;
    modsAll += want.length;
    for (const id of want) {
      if (ids.includes(id)) modsRight++;
      if (ids.some((x) => textOf(x) === textOf(id))) modsSame++;
    }
  }
  return { exact, same, modsRight, modsSame, modsAll, unmatched, choices, n: list.length };
}
const otherNames = game.map((g) => g.name);
const reqOf = (u) => requiredLevel(u.current.map((m) => m.id), newMods, bases.get(u.base)?.reqLevel ?? 0);
// Every other item known (as for a reworked item): mods no other item uses first.
const usedBy = new Map();
for (const u of newU) for (const m of u.mods) {
  if (!usedBy.has(m.id)) usedBy.set(m.id, new Set());
  usedBy.get(m.id).add(u.name);
}
const othersKnown = (u) => {
  const free = new Set([...newMods.keys()].filter((id) => ![...(usedBy.get(id) ?? [])].some((n) => n !== u.name)));
  return makeRank({ freeIds: free, ownName: u.name, otherNames, reqLevel: reqOf(u) });
};
// New items with what the launch day knows: the new ids first, then ids no older item used.
const launchPlain = () => makeRank({ newIds: pool.newIds, freeIds: pool.ids });
const launch = (u) => makeRank({ newIds: pool.newIds, freeIds: pool.ids, ownName: u.name, otherNames, reqLevel: reqOf(u) });
console.log("F. item text to mod ids (simulated copy text from the truth, values rolled in range)");
for (const [label, list, rank] of [
  ["all PoB2 unique items, every other item known", newU, othersKnown],
  ["new unique items, launch day, new ids first only", truthNew, launchPlain],
  ["new unique items, launch day, + names and level", truthNew, launch],
]) {
  for (const advanced of [false, true]) {
    seed = 12345;
    const s = score(list, rank, advanced);
    console.log(
      `  ${label}, ${advanced ? "Ctrl+Alt+C" : "Ctrl+C"}: items: same ids ${pct(s.exact, s.n)}, same text and ranges ${pct(s.same, s.n)}; mods: same id ${pct(s.modsRight, s.modsAll)}, same text and ranges ${pct(s.modsSame, s.modsAll)}; lines left ${s.unmatched}; picks with a choice of text ${s.choices}`,
    );
  }
}

// G. Granted skills: "Grants Skill: <name>" to the mod id
const granted = grantedSkillMods(args.dump);
const idsOf = new Map();
for (const [name, ids] of granted) for (const id of ids) idsOf.set(id, name);
let gAll = 0;
let gOne = 0;
let gRight = 0;
for (const u of newU) {
  for (const m of u.current) {
    if (!idsOf.has(m.id)) continue;
    gAll++;
    const cands = granted.get(idsOf.get(m.id));
    if (cands.length === 1) gOne++;
    const best = [...cands].sort((a, b) => launch(u)(newMods.get(a) ?? { id: a }) - launch(u)(newMods.get(b) ?? { id: b }) || (a < b ? -1 : 1))[0];
    if (best === m.id) gRight++;
  }
}
const noText = newU.flatMap((u) => u.current).filter((m) => !newMods.has(m.id));
console.log("G. granted skills");
console.log(`  item mods without stat text: ${noText.length}; of them granting a skill: ${gAll}; skill name names one mod: ${pct(gOne, gAll)}; right mod picked: ${pct(gRight, gAll)}`);

// H. Mods to new items from the files alone (guess.mjs), no copy of the item
const freshGame = game.filter((g) => !oldNames.has(g.name));
const guess = guessMods({
  fresh: freshGame,
  oldNames: [...oldNames],
  mods: guessInput({ newMods, modRows: readJsonl(join(args.dump, "mods.jsonl")), pool }),
});
const truthOf = new Map(truthNew.map((u) => [u.name, new Set(u.mods.map((m) => m.id))]));
const tiers = new Map();
let gRightAll = 0;
let gWrongAll = 0;
let gMissAll = 0;
let gTruthAll = 0;
const perItem = [];
for (const u of truthNew) {
  const want = new Set(u.current.filter((m) => newMods.has(m.id)).map((m) => m.id));
  const got = guess.byItem.get(u.name) ?? [];
  let right = 0;
  let wrong = 0;
  for (const g of got) {
    const t = tiers.get(g.tier) ?? { n: 0, ok: 0 };
    t.n++;
    // Right for the tier: a mod of the item in any variant.
    if (truthOf.get(u.name).has(g.id)) t.ok++;
    else wrong++;
    if (want.has(g.id)) right++;
    tiers.set(g.tier, t);
  }
  const missing = [...want].filter((id) => !got.some((g) => g.id === id)).length;
  gRightAll += right;
  gWrongAll += wrong;
  gMissAll += missing;
  gTruthAll += want.size;
  perItem.push({ right, wrong, missing, want: want.size });
}
// Assignments to the game names PoB2 never took up cannot be checked.
const unchecked = freshGame.filter((g) => !truthOf.has(g.name)).reduce((n, g) => n + (guess.byItem.get(g.name)?.length ?? 0), 0);
console.log("H. mods of new unique items guessed from the files (no copy)");
for (const tier of ["name", "guessed"]) {
  const t = tiers.get(tier) ?? { n: 0, ok: 0 };
  console.log(`  ${tier}: ${t.n} placed, right ${pct(t.ok, t.n)}`);
}
console.log(`  placed on names PoB2 never took up (not checkable): ${unchecked}; special mods left unplaced: ${guess.unplaced.length}`);
console.log(`  per item, over the ${truthNew.length} new items (mods with text, current variant): right ${pct(gRightAll, gTruthAll)}, wrong ${gWrongAll} (not a mod of the item in any variant), missing ${gMissAll}`);
console.log(`  items with every mod right and none wrong: ${perItem.filter((p) => p.missing === 0 && p.wrong === 0).length}; with at least one right: ${perItem.filter((p) => p.right > 0).length}; with none placed: ${perItem.filter((p) => p.right + p.wrong === 0).length}`);
