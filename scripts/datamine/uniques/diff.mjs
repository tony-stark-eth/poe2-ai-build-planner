// What changed between two game versions, as far as unique items go: the pool
// of mods a new unique item can use, clusters of adjacent special mods, and the
// known unique items whose mods changed.

// oldUniques: parseExportUniques of the previous PoB2; oldMods / newMods:
// parseModFile of the previous and the new ModItemExclusive.lua; rowOf: mod id
// -> row in the new Mods table (from dump.lua), for the clusters.
export function modPool({ oldUniques, oldMods, newMods, rowOf = new Map() }) {
  const usedOld = new Set(oldUniques.flatMap((u) => u.mods.map((m) => m.id)));
  const newIds = new Set([...newMods.keys()].filter((id) => !oldMods.has(id)));
  const ids = new Set([...newMods.keys()].filter((id) => newIds.has(id) || !usedOld.has(id)));

  // A special mod: its group has no member outside the new ids (a stat made
  // for this item), as opposed to a numbered copy of a common stat.
  const groupHasOld = new Set();
  for (const mod of newMods.values()) if (!newIds.has(mod.id)) groupHasOld.add(mod.group);
  const special = [...newIds].filter((id) => !groupHasOld.has(newMods.get(id).group));
  const withRow = special.filter((id) => rowOf.has(id)).sort((a, b) => rowOf.get(a) - rowOf.get(b));
  const clusters = [];
  for (const id of withRow) {
    const last = clusters.at(-1);
    if (last && rowOf.get(id) - rowOf.get(last.ids.at(-1)) <= 2) last.ids.push(id);
    else clusters.push({ ids: [id] });
  }
  return { ids, newIds, special: new Set(special), clusters };
}

const sameLines = (a, b) => JSON.stringify(a?.lines ?? null) === JSON.stringify(b?.lines ?? null);

// Known unique items whose current mods are gone or read differently in the
// new mod file. Each entry: { name, kind, balance, gone: [id], changed: [{ id,
// what, before, after }] }; `what` is "numbers" when a number changed and
// "wording" when only the words did; `balance` is true for a gone mod or a
// number change (PoB2 then adds a "Pre <version>" variant).
export function reworkedUniques({ oldUniques, oldMods, newMods }) {
  const out = [];
  for (const u of oldUniques) {
    const gone = [];
    const changed = [];
    for (const m of u.current) {
      if (m.ranges) continue; // the entry pins its own ranges
      const before = oldMods.get(m.id);
      const after = newMods.get(m.id);
      if (!before) continue; // not an exclusive mod (e.g. a veiled one)
      if (!after) gone.push(m.id);
      else if (!sameLines(before, after)) {
        const numbers = (x) => JSON.stringify((x.lines.join("\n").match(/-?[\d.]+/g) ?? []).sort());
        const what = numbers(before) === numbers(after) ? "wording" : "numbers";
        changed.push({ id: m.id, what, before: before.lines, after: after.lines });
      }
    }
    if (gone.length || changed.length) {
      const balance = gone.length > 0 || changed.some((c) => c.what === "numbers");
      out.push({ name: u.name, kind: u.kind, balance, gone, changed });
    }
  }
  return out;
}

// Base candidates for a stash category, from PoB2's base list.
const STASH_TO_TYPE = {
  "Body Armour": ["Body Armour"],
  Mace: ["One Handed Mace", "Two Handed Mace"],
  Sword: ["One Handed Sword", "Two Handed Sword"],
  Axe: ["One Handed Axe", "Two Handed Axe"],
  Warstaff: ["Staff"],
  Staff: ["Staff"],
};
// The visual id's attribute part ("FourUnique<Body><StrInt><N>" -> str_int_armour)
// narrows armour to one defence type. Measured on 0.5: the right base is among
// the candidates for 52 of the 56 items new in 0.5 (median 31 candidates).
export function baseCandidates(stashType, bases, visual = "") {
  const types = STASH_TO_TYPE[stashType] ?? [stashType];
  const attr = visual.match(/^FourUnique(?:Body|Boots|Gloves|Helmet|Shield)((?:Str|Dex|Int)+)\d/)?.[1];
  const tag = attr ? `${attr.match(/Str|Dex|Int/g).join("_").toLowerCase()}_armour` : null;
  return [...bases.values()]
    .filter((b) => types.includes(b.type) || types.includes(b.subType))
    .filter((b) => !tag || b.tags.includes(tag))
    .map((b) => b.name);
}
