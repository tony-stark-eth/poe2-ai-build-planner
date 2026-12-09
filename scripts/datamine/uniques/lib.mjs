// Shared parts of the unique-item generator: readers for PoB2's own files and
// for the tables dump.lua writes, the base guess from the visual identity, and
// the matcher from an item's text lines to mod ids.
//
// Nothing here holds game data; every name, id and text comes from the files
// the caller names. Keep generated output outside the repository.

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

export function readJsonl(path) {
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
}

// --- PoB2 src/Export/Uniques/*.lua -----------------------------------------

const TAG_RE = /^((?:\{[^}]*\})*)(.*)$/;
const MOD_RE = /^([A-Za-z0-9_]+)((?:\[[-\d.]+,[-\d.]+\])*)$/;
const SPEC_RE = /^([A-Za-z ]+): (.+)$/;

// One block of an Export/Uniques file: name, base, variants and mod lines.
// `current` holds the mods of the last variant (or all when there are none).
export function parseUniqueBlock(block, kind) {
  const lines = block.split("\n").filter((l) => l.trim() !== "");
  const entry = { kind, name: lines[0], base: lines[1], variants: [], specs: [], mods: [], other: [] };
  for (const line of lines.slice(2)) {
    const spec = !line.startsWith("{") && line.match(SPEC_RE);
    if (spec) {
      if (spec[1] === "Variant") entry.variants.push(spec[2]);
      else entry.specs.push(line);
      continue;
    }
    const [, tags, body] = line.match(TAG_RE);
    const v = tags.match(/\{variant:([\d,]+)\}/);
    const m = body.match(MOD_RE);
    if (m) {
      const ranges = [...m[2].matchAll(/\[([-\d.]+),([-\d.]+)\]/g)].map((r) => [Number(r[1]), Number(r[2])]);
      entry.mods.push({
        id: m[1],
        variants: v ? v[1].split(",").map(Number) : null,
        ranges: ranges.length ? ranges : null,
        tags,
      });
    } else {
      entry.other.push(line);
    }
  }
  const last = entry.variants.length || null;
  entry.current = entry.mods.filter((m) => m.variants === null || m.variants.includes(last));
  return entry;
}

export function parseExportUniques(clone) {
  const dir = join(clone, "src/Export/Uniques");
  const out = [];
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith(".lua")) continue;
    const kind = file.slice(0, -4);
    const text = readFileSync(join(dir, file), "utf8");
    for (const m of text.matchAll(/\[\[\r?\n([\s\S]*?)\]\]/g)) {
      out.push(parseUniqueBlock(m[1].replace(/\r/g, ""), kind));
    }
  }
  return out;
}

// --- PoB2 src/Data/ModItemExclusive.lua (one mod per line) ------------------

function luaStrings(s) {
  const out = [];
  for (const m of s.matchAll(/"((?:[^"\\]|\\.)*)"/g)) out.push(m[1].replace(/\\(.)/g, "$1"));
  return out;
}

// id -> { lines, level, group, statOrder, modTags }
export function parseModFile(path) {
  const mods = new Map();
  for (const raw of readFileSync(path, "utf8").split("\n")) {
    const head = raw.match(/^\s*\["([^"]+)"\]\s*=\s*\{\s*(.*)\},?\s*$/);
    if (!head) continue;
    const body = head[2];
    // The text lines are the plain strings before the first named field after affix.
    let rest = body.replace(/^affix\s*=\s*"(?:[^"\\]|\\.)*",\s*/, "");
    const lines = [];
    for (let m = rest.match(/^"((?:[^"\\]|\\.)*)",\s*/); m; m = rest.match(/^"((?:[^"\\]|\\.)*)",\s*/)) {
      lines.push(m[1].replace(/\\(.)/g, "$1"));
      rest = rest.slice(m[0].length);
    }
    const field = (name) => {
      const m = rest.match(new RegExp(`\\b${name}\\s*=\\s*("(?:[^"\\\\]|\\\\.)*"|-?[\\d.]+|\\{[^}]*\\})`));
      return m ? m[1] : null;
    };
    const level = Number(field("level") ?? 1);
    const groupRaw = field("group");
    const statOrderRaw = field("statOrder");
    const modTagsRaw = field("modTags");
    mods.set(head[1], {
      id: head[1],
      lines,
      level,
      group: groupRaw ? luaStrings(groupRaw)[0] : "",
      statOrder: statOrderRaw ? (statOrderRaw.match(/-?[\d.]+/g) ?? []).map(Number) : [],
      modTags: modTagsRaw ? luaStrings(modTagsRaw) : [],
    });
  }
  return mods;
}

// --- PoB2 src/Data/Bases/*.lua ----------------------------------------------

// Two layouts. Up to PoB2's "same name base types" change (upstream #2652)
// itemBases is keyed by the base's name. Since then it is keyed by GGG's base
// type id, the name is the field `name`, and several bases may share a name
// (PoB2 lists them in data.itemBasesByName). The map returned here is keyed by
// name either way: the value is the base PoB2's data.getItemBase resolves the
// name to (not hidden first, then the lowest level requirement, then the id),
// with `id` (null in the old layout) and, where bases share the name,
// `variants` (all of them, the default first). In the old layout every value
// is the base as before, plus `id: null` and `hidden`.
export function parseBases(clone) {
  const dir = join(clone, "src/Data/Bases");
  const byName = new Map();
  for (const file of readdirSync(dir).sort()) {
    if (!file.endsWith(".lua")) continue;
    const text = readFileSync(join(dir, file), "utf8");
    for (const m of text.matchAll(/itemBases\["((?:[^"\\]|\\.)*)"\] = \{\n([\s\S]*?)\n\}/g)) {
      const body = m[2];
      // Lua string escapes: "\n" separates the lines of a base's implicits.
      const str = (k) =>
        body
          .match(new RegExp(`\\b${k} = "((?:[^"\\\\]|\\\\.)*)"`))?.[1]
          ?.replace(/\\(.)/g, (_, c) => (c === "n" ? "\n" : c)) ?? null;
      // The field `name` stands on a line of its own (nested tables are inline).
      const named = body.match(/^\s*name = "((?:[^"\\]|\\.)*)"/m)?.[1]?.replace(/\\(.)/g, "$1") ?? null;
      const name = named ?? m[1];
      const base = {
        name,
        file: file.slice(0, -4),
        type: str("type"),
        subType: str("subType"),
        implicit: str("implicit"),
        reqLevel: Number(body.match(/req = \{[^}]*\blevel = (\d+)/)?.[1] ?? 0),
        tags: [...(body.match(/tags = \{([^}]*)\}/)?.[1] ?? "").matchAll(/(\w+) = true/g)].map((t) => t[1]),
        id: named === null ? null : m[1],
        hidden: /^\s*hidden = true,/m.test(body),
      };
      if (named === null) {
        // Old layout: a key written twice keeps the later base, as in Lua.
        byName.set(name, [base]);
      } else {
        const list = byName.get(name) ?? [];
        const at = list.findIndex((b) => b.id === base.id);
        if (at >= 0) list[at] = base;
        else list.push(base);
        byName.set(name, list);
      }
    }
  }
  const bases = new Map();
  for (const [name, list] of byName) {
    // data.getItemBase's order (Data.lua): visible first, level (absent is 1), id.
    list.sort((a, b) => a.hidden - b.hidden || (a.reqLevel || 1) - (b.reqLevel || 1) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const base = list[0];
    if (list.length > 1) base.variants = list;
    bases.set(name, base);
  }
  return bases;
}

// --- Tables from dump.lua ---------------------------------------------------

// The unique items the game files name: from UniqueStashLayout, with the name
// from Words (Text2, as PoB2's flavourText.lua does), the stash category and
// the visual identity id. One row per name (alternate art rows dropped).
export function gameUniques(dumpDir) {
  const words = readJsonl(join(dumpDir, "words.jsonl"));
  const layout = readJsonl(join(dumpDir, "uniquestashlayout.jsonl"));
  const seen = new Map();
  for (const row of layout) {
    const word = words[row["WordsKey#"] - 1];
    if (!word) continue;
    const name = word.Text2 || word.Text;
    if (seen.has(name) && row.IsAlternateArt) continue;
    if (!seen.has(name)) {
      seen.set(name, {
        name,
        row: row["#"],
        stashType: row.UniqueStashTypes,
        visual: row.ItemVisualIdentity,
        renamed: row.RenamedVersion != null,
      });
    }
  }
  return [...seen.values()];
}

// Base guess from the visual identity: "FourUnique<Kind><N>" (letters and
// underscores after the number are variants) names the base "Four<Kind><N>"
// for most armour and weapons. Returns base names (may be empty).
// Measured on 0.5 against PoB2: right for 262 of 274 guesses.
export function guessBaseFromVisual(visual, baseItemTypes) {
  const m = visual.match(/^FourUnique([A-Za-z]+?)(\d+)[a-z_]*$/);
  // Jewellery numbers its unique art apart from its bases (measured on 0.5:
  // 3 of 31 right), so no guess there.
  if (!m || /^(Amulet|Ring|Belt)$/.test(m[1])) return [];
  const want = `Four${m[1]}${m[2]}`;
  return baseItemTypes.filter((b) => b.Id.split("/").pop() === want).map((b) => b.Name);
}

// --- Matching item text to mods ---------------------------------------------

const RANGE_RE = /\((-?[\d.]+)-(-?[\d.]+)\)/g;

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A mod line as a pattern: every "(a-b)" becomes a number slot with its range.
export function lineTemplate(text) {
  const ranges = [];
  let re = "";
  let last = 0;
  for (const m of text.matchAll(RANGE_RE)) {
    re += escapeRe(text.slice(last, m.index));
    re += "([\\d.]+)";
    ranges.push([Number(m[1]), Number(m[2])]);
    last = m.index + m[0].length;
  }
  re += escapeRe(text.slice(last));
  return { text, re: new RegExp(`^${re.trim()}$`), ranges };
}

// An item line from the game's copy: drop the "(implicit)"-style suffixes and
// pull out advanced-copy ranges ("+15(10-20)" -> value 15, range 10..20).
export function normaliseItemLine(line) {
  const given = [];
  const text = line
    .replace(/\s+\((implicit|enchant|rune|crafted|fractured|desecrated|augmented)\)$/i, "")
    .replace(/\s+(?:-|—) Unscalable Value$/, "")
    .replace(/([\d.]+)\((-?[\d.]+)-(-?[\d.]+)\)/g, (_, v, a, b) => {
      given.push([Number(a), Number(b)]);
      return v;
    })
    .replace(/([\d.]+)\((-?[\d.]+)\)/g, "$1") // current(base) of a fixed value
    .trim();
  return { text, given };
}

function within(value, [a, b]) {
  const lo = Math.min(Math.abs(a), Math.abs(b));
  const hi = Math.max(Math.abs(a), Math.abs(b));
  return value >= lo - 1e-9 && value <= hi + 1e-9;
}

// How well template line `tpl` explains the item line: null when the text
// does not fit, else { inRange, exactRanges }.
function fitLine(tpl, item) {
  const m = item.text.match(tpl.re);
  if (!m) return null;
  let inRange = true;
  let exactRanges = item.given.length === tpl.ranges.length && item.given.length > 0;
  tpl.ranges.forEach((r, i) => {
    const v = Number(m[i + 1]);
    if (!within(v, r)) inRange = false;
    const g = item.given[i];
    if (!g || Math.abs(g[0]) !== Math.abs(r[0]) || Math.abs(g[1]) !== Math.abs(r[1])) exactRanges = false;
  });
  return { inRange, exactRanges };
}

export function buildIndex(mods) {
  const byFirstLine = new Map();
  for (const mod of mods.values()) {
    if (!mod.lines.length) continue;
    const tpls = mod.lines.map(lineTemplate);
    const key = tpls[0].text.replace(RANGE_RE, "#").replace(/[\d.]+/g, "#");
    const entry = { mod, tpls };
    if (!byFirstLine.has(key)) byFirstLine.set(key, []);
    byFirstLine.get(key).push(entry);
  }
  return byFirstLine;
}

function lineKey(text) {
  return text.replace(/[\d.]+/g, "#");
}

// Matches item lines (already normalised) to mods. `rank(mod)` orders the
// candidates that fit equally well (lower is better), e.g. new mods first.
// Returns { picks: [{ id, lines:[i...], alternatives, inRange }], unmatched: [i...] }.
export function matchLines(itemLines, index, rank = () => 0) {
  const picks = [];
  const used = new Set();
  for (let i = 0; i < itemLines.length; i++) {
    if (used.has(i)) continue;
    const cands = [];
    for (const entry of index.get(lineKey(itemLines[i].text)) ?? []) {
      let ok = true;
      let inRange = true;
      let exact = true;
      for (let k = 0; k < entry.tpls.length; k++) {
        const item = itemLines[i + k];
        const fit = item && !used.has(i + k) ? fitLine(entry.tpls[k], item) : null;
        if (!fit) {
          ok = false;
          break;
        }
        inRange &&= fit.inRange;
        exact &&= fit.exactRanges;
      }
      if (ok) cands.push({ entry, inRange, exact });
    }
    if (!cands.length) continue;
    cands.sort(
      (a, b) =>
        Number(b.exact) - Number(a.exact) ||
        Number(b.inRange) - Number(a.inRange) ||
        b.entry.tpls.length - a.entry.tpls.length ||
        rank(a.entry.mod) - rank(b.entry.mod) ||
        Number(!a.entry.mod.id.startsWith("Unique")) - Number(!b.entry.mod.id.startsWith("Unique")) ||
        (a.entry.mod.id < b.entry.mod.id ? -1 : a.entry.mod.id > b.entry.mod.id ? 1 : 0),
    );
    const best = cands[0];
    const span = best.entry.tpls.length;
    for (let k = 0; k < span; k++) used.add(i + k);
    const sameText = (c) => c.entry.tpls.map((t) => t.text).join("\n") === best.entry.tpls.map((t) => t.text).join("\n");
    picks.push({
      id: best.entry.mod.id,
      lines: Array.from({ length: span }, (_, k) => i + k),
      inRange: best.inRange,
      // Other mods that fit as well: same text and range (no difference for
      // PoB2) or a real choice a person has to make.
      sameText: cands.slice(1).filter((c) => c.exact === best.exact && c.inRange === best.inRange && sameText(c)).map((c) => c.entry.mod.id),
      otherText: cands.slice(1).filter((c) => c.exact === best.exact && c.inRange === best.inRange && !sameText(c)).map((c) => c.entry.mod.id),
    });
  }
  const unmatched = itemLines.map((_, i) => i).filter((i) => !used.has(i));
  return { picks, unmatched };
}

// --- Copy text ----------------------------------------------------------------

// Parses the text the game copies with Ctrl+C (or Ctrl+Alt+C). Returns name,
// base, item class, the implicit lines and the other mod lines; the flavour
// text (the last section of a unique without numbers) is dropped by the caller
// through unmatched lines.
export function parseCopyText(text) {
  const sections = text
    .replace(/\r/g, "")
    .split(/\n-{4,}\n/)
    .map((s) => s.split("\n").filter((l) => l.trim() !== ""));
  const head = sections[0] ?? [];
  const cls = head.find((l) => l.startsWith("Item Class:"))?.slice(12).trim() ?? null;
  const rarity = head.find((l) => l.startsWith("Rarity:"))?.slice(7).trim() ?? null;
  const names = head.filter((l) => !/^(Item Class|Rarity):/.test(l));
  const out = { itemClass: cls, rarity, name: names[0] ?? null, base: names[1] ?? null, implicits: [], lines: [], granted: [] };
  const meta = /^(Requirements|Requires|Level|Str|Dex|Int|Item Level|Sockets|Quality|Armour|Evasion|Energy Shield|Block|Physical Damage|Elemental Damage|Fire Damage|Cold Damage|Lightning Damage|Chaos Damage|Critical Hit Chance|Attacks per Second|Reload Time|Spirit|Charm Slots|Limited to|Radius|Recovers|Consumes|Currently has|Lasts|Uses|Note|Corrupted|Mirrored|Unidentified|Unmodifiable|Right click|Place into|Can only)\b/;
  for (const section of sections.slice(1)) {
    for (const raw of section) {
      if (/^\{.*\}$/.test(raw.trim())) continue; // advanced-copy headers
      if (raw.startsWith("Grants Skill:")) {
        out.granted.push(raw.trim());
        continue;
      }
      if (meta.test(raw)) continue;
      if (/\((implicit)\)$/i.test(raw)) out.implicits.push(raw);
      else if (/\((rune|enchant|desecrated|augmented)\)$/i.test(raw)) continue;
      else out.lines.push(raw);
    }
  }
  return out;
}

// --- Writing an Export/Uniques block -----------------------------------------

export function exportBlock({ name, base, mods, notes = [] }) {
  const lines = ["[[", name, base];
  for (const id of mods) lines.push(id);
  lines.push("]],");
  return [...notes.map((n) => `-- ${n}`), ...lines].join("\n");
}

// --- Ranking candidate mods ----------------------------------------------------

// The name as it would stand in a mod id: "Some Name's Thing" -> "SomeNamesThing".
export function compactName(name) {
  return name.replace(/[^A-Za-z0-9]/g, "");
}

// Orders mods that fit an item line equally well (lower is better): for a
// known item its own mods first, then new ids, then ids no known unique uses; ids another item of the same
// batch took already come later; a mod whose level asks for more than the
// item's level requirement (PoB2: floor(level * 0.8)) comes last; an id that
// carries the compact name of another unique item comes later, one with only
// the item's own name earlier.
export function makeRank({
  newIds = new Set(),
  freeIds = new Set(),
  taken = new Set(),
  ownIds = new Set(),
  ownName = null,
  otherNames = [],
  reqLevel = null,
}) {
  const own = ownName ? compactName(ownName) : null;
  const others = otherNames.map(compactName).filter((n) => n.length >= 6 && n !== own);
  return (mod) => {
    if (ownIds.has(mod.id)) return -20; // the known entry's own mod, for a known item
    let r = newIds.has(mod.id) ? 0 : freeIds.has(mod.id) ? 2 : 4;
    if (taken.has(mod.id)) r += 3;
    if (reqLevel != null && Math.floor((mod.level ?? 1) * 0.8) > reqLevel) r += 10;
    // Another item's name wins: some items copy other items' mods
    // under ids that carry both names.
    if (others.some((n) => mod.id.includes(n))) r += 5;
    else if (own && mod.id.includes(own)) r -= 5;
    return r;
  };
}

// PoB2's level requirement of a unique item: the base's, or floor(0.8 * the
// highest mod level) when that is higher (src/Export/Scripts/uModsToText.lua).
export function requiredLevel(modIds, mods, baseLevel = 0) {
  let req = baseLevel;
  for (const id of modIds) {
    const m = mods.get(id);
    if (m) req = Math.max(req, Math.floor(m.level * 0.8));
  }
  return req;
}

// --- Granted skills -------------------------------------------------------------

// Mods that grant a skill carry no stat text; the item shows "Grants Skill:
// Level N <skill>". Map from the skill's name (its gem's base item name, as
// in BaseItemTypes) to the mod ids that grant it, from dump.lua's tables.
export function grantedSkillMods(dumpDir) {
  const baseName = new Map(readJsonl(join(dumpDir, "baseitemtypes.jsonl")).map((b) => [b.Id, b.Name]));
  const out = new Map();
  for (const row of readJsonl(join(dumpDir, "modgrantedskills.jsonl"))) {
    const name = baseName.get(row.SkillGem);
    if (!name || !row.Mod) continue;
    if (!out.has(name)) out.set(name, []);
    out.get(name).push(row.Mod);
  }
  return out;
}

export function grantedSkillName(line) {
  return line.match(/^Grants Skill: (?:Level [\d()-]+ )?(.+)$/)?.[1]?.trim() ?? null;
}
