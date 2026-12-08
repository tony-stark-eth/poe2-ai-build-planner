// Guessing which new unique item a mod belongs to, from the game files alone
// (no copy of the item). The files do not link a unique item to its mods, so
// this only reads hints and says how sure each one is:
//
// - "name": the mod's id, type or family carries the whole name of exactly
//   one new item, compacted ("...FooBar..." for "Foo Bar", "...FoosBar..." or
//   "...FooBar..." for "Foo's Bar"). Single words of a longer name are no
//   hint: measured on 0.5, common English words from names stand in dozens
//   of ids, one is even the name of a mod family. Ids of another form of the item (the runeforged implicits,
//   the mutated and the hand-wraps versions) are left out everywhere: PoB2's
//   entry does not hold them.
// - "guessed": a new special mod (a stat no older mod has) left over, given
//   to the item whose "name" mods are nearest in the rows of the Mods table
//   (at most `maxGap` rows away). Measured on 0.5: 0 of 13 right, because
//   neighbouring rows mix items; it is there to show that, not to be used.
//
// Measured on 0.4 -> 0.5 (measure.mjs, section H); read those numbers before
// trusting a tier. Everything here works on what the caller passes in; it
// names no item.

const STOP = new Set(["the", "of", "and", "a", "an", "in", "to", "from"]);
// Ids of another form of a unique item than PoB2's entry: the implicits a
// runeforged item gets, the mutated version and the hand-wraps version.
const OTHER_FORM = /Verisium|Mutated|^HandWraps/;

// The whole name compacted, with and without the possessive "s".
export function nameKeys(name) {
  const words = name.split(/\s+/).map((w) => w.replace(/[^A-Za-z']/g, "")).filter(Boolean);
  const cap = (w) => w.charAt(0).toUpperCase() + w.slice(1);
  const forms = (list) => [list.map((w) => cap(w.replace(/'/g, ""))).join(""), list.map((w) => cap(w.replace(/'s$/, "").replace(/'/g, ""))).join("")];
  const keys = forms(words);
  // Without "of", "the" and the like when two words or more remain.
  const main = words.filter((w) => !STOP.has(w.toLowerCase()));
  if (main.length >= 2) keys.push(...forms(main));
  return [...new Set(keys)].filter((k) => k.length >= 5);
}

// A word stands in an id as a CamelCase part: followed by an upper-case
// letter, a digit, an underscore or the end.
function holds(id, word) {
  let at = id.indexOf(word);
  while (at >= 0) {
    const next = id.charAt(at + word.length);
    if (next === "" || /[A-Z0-9_]/.test(next)) return true;
    at = id.indexOf(word, at + 1);
  }
  return false;
}

// fresh: [{ name }] the new unique items; oldNames: names of the items the
// previous PoB2 knows; mods: [{ id, row, type, families, special }] the new
// mods to place (special: a stat no older mod has). Returns
// { byItem: Map(name -> [{ id, tier, why }]), unplaced: [id] }.
export function guessMods({ fresh, oldNames, mods, maxGap = 5 }) {
  const oldKeys = new Set(oldNames.flatMap((n) => nameKeys(n)));
  const keysOf = new Map(fresh.map((f) => [f.name, nameKeys(f.name).filter((k) => !oldKeys.has(k))]));
  const owner = new Map();
  const set = (id, name, tier, why) => owner.set(id, { name, tier, why });

  // 1. Names in id, type or family.
  for (const mod of mods) {
    if (OTHER_FORM.test(mod.id)) continue;
    const texts = [mod.id, mod.type ?? "", ...(mod.families ?? [])];
    const hits = new Set();
    let why = null;
    for (const f of fresh) {
      const key = keysOf.get(f.name).find((k) => texts.some((t) => holds(t, k)));
      if (key) {
        hits.add(f.name);
        why = `name "${key}" in ${holds(mod.id, key) ? "id" : "type or family"}`;
      }
    }
    if (hits.size === 1) set(mod.id, [...hits][0], "name", why);
  }

  const special = mods.filter((m) => m.special && Number.isFinite(m.row) && !OTHER_FORM.test(m.id));
  // 2. The new special mods: the item whose mods are nearest.
  const placed = [...owner.entries()].map(([id, o]) => ({ row: mods.find((m) => m.id === id)?.row, name: o.name })).filter((p) => Number.isFinite(p.row));
  for (const m of special) {
    if (owner.has(m.id)) continue;
    let best = null;
    for (const p of placed) {
      const gap = Math.abs(p.row - m.row);
      if (gap <= maxGap && (!best || gap < best.gap)) best = { gap, name: p.name };
    }
    if (best) set(m.id, best.name, "guessed", `${best.gap} rows from a mod of the item`);
  }

  const byItem = new Map(fresh.map((f) => [f.name, []]));
  for (const [id, o] of owner) byItem.get(o.name).push({ id, tier: o.tier, why: o.why });
  const unplaced = special.filter((m) => !owner.has(m.id)).map((m) => m.id);
  return { byItem, unplaced };
}

// The mods guessMods needs, from parseModFile's map, dump.lua's mods table and
// modPool's result.
export function guessInput({ newMods, modRows, pool }) {
  const rowOf = new Map(modRows.map((r) => [r.Id, r]));
  return [...pool.ids]
    .filter((id) => newMods.has(id))
    .map((id) => {
      const r = rowOf.get(id);
      return { id, row: r?.["#"], type: r?.Type ?? null, families: r?.Family ?? [], special: pool.special.has(id) };
    });
}
