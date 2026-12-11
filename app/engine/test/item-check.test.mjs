// Tests of `checkItem` (api.lua): an item as the game's text writes it, measured in each place it fits, on the WebAssembly
// engine under Node. No item text, base name or mod line is written down here: the text is made at run time from what the
// build holds (`clipboardOf`) and from PoB2's own base list, and classes and skills are found by their properties.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { pobEngine } from "../node/load.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, "..", "..");
const clone = process.env.POB2_CLONE;
const LEVEL = 90;
const UTILITY = [
  "buff",
  "minion",
  "totem",
  "curse",
  "trigger",
  "payoff",
  "meta",
  "aura",
  "mark",
  "duration",
  "persistent",
  "travel",
  "warcry",
];

const HELPERS = `
-- PoB2's bases by the name the game writes: older PoB2 keys data.itemBases by name; since its same-name bases change by
-- base type id, with the name in base.name and one default base per name (data.getItemBase).
local basesByName
local function bases()
  if not basesByName then
    basesByName = {}
    for key, base in pairs(data.itemBases) do
      local name = base.name or key
      basesByName[name] = data.getItemBase and data.getItemBase(name) or base
    end
  end
  return basesByName
end
local report = dofile("/engine/report.lua")
function classList()
  local out = {}
  for id, c in pairs(build.spec.tree.classes) do
    out[#out + 1] = string.format("%s,%d,%d,%d", c.name, c.base_str or 0, c.base_dex or 0, c.base_int or 0)
  end
  table.sort(out)
  return table.concat(out, "\\n")
end
function stateText()
  local o = build.calcsTab.mainOutput
  local keys = {}
  for key, v in pairs(o) do if type(v) == "number" then keys[#keys + 1] = key end end
  table.sort(keys)
  local parts = {}
  for _, key in ipairs(keys) do parts[#parts + 1] = key .. "=" .. string.format("%.17g", o[key]) end
  local items = {}
  for name, control in pairs(build.itemsTab.slots) do items[#items + 1] = name .. "=" .. tostring(control.selItemId) end
  table.sort(items)
  local all = {}
  for id, item in pairs(build.itemsTab.items) do all[#all + 1] = tostring(id) end
  table.sort(all)
  local groups = {}
  for i, g in ipairs(build.skillsTab.socketGroupList) do
    groups[#groups + 1] = i .. ":" .. #g.gemList .. ":" .. tostring(g.gemList[1] and g.gemList[1].skillId)
  end
  return table.concat(parts, ",") .. "|" .. table.concat(items, ",") .. "|" .. table.concat(all, ",") .. "|" .. table.concat(groups, ",") .. "|" .. tostring(build.mainSocketGroup)
end
function fullNow()
  build.buildFlag = true
  runCallback("OnFrame")
  local o = build.calcsTab.mainOutput
  return string.format("%.17g|%.17g", report.figure(o), tonumber(o.TotalEHP) or 0)
end
-- the item a slot holds, written in the game's format; \`change\` (a number) is added to the first number of the first
-- explicit line that has one
function clipboardOf(slotName, title, change)
  local control = build.itemsTab.slots[slotName]
  local item = build.itemsTab.items[control.selItemId]
  local function ranged(modLine)
    local line = modLine.line
    local scalar = modLine.displayValueScalar and (modLine.valueScalar or 1) * modLine.displayValueScalar or modLine.valueScalar
    return itemLib.applyRange(line, modLine.range or main.defaultItemAffixQuality, scalar, modLine.corruptedRange) or line
  end
  local out = { "Item Class: " .. item.base.type, "Rarity: Rare", title, item.baseName, "--------" }
  if (item.quality or 0) > 0 then out[#out + 1] = "Quality: +" .. item.quality .. "%"; out[#out + 1] = "--------" end
  out[#out + 1] = "Requires: Level " .. (item.requirements.level or 1)
  out[#out + 1] = "--------"
  out[#out + 1] = "Item Level: " .. (item.itemLevel or 1)
  out[#out + 1] = "--------"
  for _, modLine in ipairs(item.implicitModLines or {}) do
    if item:CheckModLineVariant(modLine) then out[#out + 1] = ranged(modLine) .. " (implicit)" end
  end
  out[#out + 1] = "--------"
  local changed = false
  for _, modLine in ipairs(item.explicitModLines or {}) do
    if item:CheckModLineVariant(modLine) then
      local line = ranged(modLine)
      if change and not changed then
        local n = line:gsub("%d+%.?%d*", function(d) return tostring(tonumber(d) + change) end, 1)
        if n ~= line then line = n; changed = true end
      end
      out[#out + 1] = line
    end
  end
  return table.concat(out, "\\n")
end
-- the first base (by name) of a type that grants a skill the held weapon's base does not, as an identified rare's text
function grantingText(slotName)
  local control = build.itemsTab.slots[slotName]
  local item = build.itemsTab.items[control.selItemId]
  if not item then return "" end
  local names = {}
  for name, base in pairs(bases()) do
    if base.type == item.base.type and type(base.implicit) == "string" and base.implicit:find("Grants Skill") and base.implicit ~= item.base.implicit then
      names[#names + 1] = name
    end
  end
  table.sort(names)
  if #names == 0 then return "" end
  local implicit = bases()[names[1]].implicit:gsub("%(%d+%-%d+%)", "20")
  return table.concat({ "Item Class: " .. item.base.type, "Rarity: Rare", "Tester's Pick", names[1], "--------", "Item Level: 80", "--------", implicit .. " (implicit)" }, "\\n")
end
-- the full numbers with the text worn in a slot and the old item put back
function wearText(slot, text, offhandOff)
  local control = build.itemsTab.slots[slot]
  local old = control.selItemId
  local w2 = build.itemsTab.slots["Weapon 2"]
  local old2 = w2.selItemId
  local item = new("Item"):Item(text)
  build.itemsTab:AddItem(item, true)
  control:SetSelItemId(item.id)
  if offhandOff then w2:SetSelItemId(0) end
  local worn = fullNow()
  local o = build.calcsTab.mainOutput
  worn = worn .. "|" .. string.format("%.17g", (o.FireResistTotal or 0) + (o.ColdResistTotal or 0) + (o.LightningResistTotal or 0))
  if offhandOff then w2:SetSelItemId(old2) end
  control:SetSelItemId(old)
  build.itemsTab:DeleteItem(item, true)
  fullNow()
  return worn
end
-- a one-handed weapon base whose type PoB2's weaponTypeInfo does not list (its misc calculator counts it as two-handed), as
-- an identified rare's text; and an off-hand base put in Weapon 2 so that the pair can be measured
function unlistedOneHandText()
  local names = {}
  for name, base in pairs(bases()) do
    if not base.armour and not base.flask and not base.charm and not data.weaponTypeInfo[base.type]
      and base.tags and base.tags.onehand and not base.tags.twohand then
      names[#names + 1] = name
    end
  end
  table.sort(names)
  for _, name in ipairs(names) do
    local base = bases()[name]
    local text = table.concat({ "Item Class: " .. base.type, "Rarity: Rare", "Tester's Pick", name, "--------", "Item Level: 80" }, "\\n")
    local item = new("Item"):Item(text)
    if item.base and build.itemsTab:IsItemValidForSlot(item, "Weapon 1") then return text end
  end
  return ""
end
function holdOffhand()
  local names = {}
  for name, base in pairs(bases()) do
    if base.armour and (base.type == "Shield" or base.type == "Focus") then names[#names + 1] = name end
  end
  table.sort(names)
  local w2 = build.itemsTab.slots["Weapon 2"]
  for _, name in ipairs(names) do
    local base = bases()[name]
    local text = table.concat({ "Item Class: " .. base.type, "Rarity: Rare", "Tester's Guard", name, "--------", "Item Level: 80" }, "\\n")
    local item = new("Item"):Item(text)
    if item.base and build.itemsTab:IsItemValidForSlot(item, "Weapon 2") then
      build.itemsTab:AddItem(item, true)
      w2:SetSelItemId(item.id)
      fullNow()
      return true
    end
  end
  return false
end

-- how many skill groups come from an item or a node (source set); the calculation makes them
function grantedGroupCount()
  local n = 0
  for _, g in ipairs(build.skillsTab.socketGroupList) do if g.source then n = n + 1 end end
  return n
end
local function baseTextOf(name, title)
  local base = bases()[name]
  local lines = { "Item Class: " .. base.type, "Rarity: Rare", title, name, "--------", "Item Level: 80" }
  if type(base.implicit) == "string" and base.implicit:find("Grants Skill") then
    lines[#lines + 1] = "--------"
    lines[#lines + 1] = base.implicit:gsub("%(%d+%-%d+%)", "20") .. " (implicit)"
  end
  return table.concat(lines, "\\n")
end
local function wear(slotName, text)
  local item = new("Item"):Item(text)
  build.itemsTab:AddItem(item, true)
  build.itemsTab.slots[slotName]:SetSelItemId(item.id)
  return item
end
local function namesOf(typeName, wantGrant)
  local names = {}
  for name, base in pairs(bases()) do
    if base.type == typeName and (type(base.implicit) == "string" and base.implicit:find("Grants Skill") and true or false) == wantGrant then
      names[#names + 1] = name
    end
  end
  table.sort(names)
  return names
end
-- a sceptre that grants a skill goes into Weapon 2; answers the text of a plain focus for the same place ("" when none fits)
function holdGrantingOffhand()
  local rods = namesOf("Sceptre", true)
  -- an aura changes the numbers; prefer the sceptres that grant one
  local function aura(name) return bases()[name].implicit:find("Purity") and 0 or 1 end
  table.sort(rods, function(x, y) if aura(x) ~= aura(y) then return aura(x) < aura(y) end return x < y end)
  for _, name in ipairs(rods) do
    local item = new("Item"):Item(baseTextOf(name, "Tester's Rod"))
    if item.base and build.itemsTab:IsItemValidForSlot(item, "Weapon 2") then
      wear("Weapon 2", baseTextOf(name, "Tester's Rod"))
      fullNow()
      for _, focus in ipairs(namesOf("Focus", false)) do
        local text = baseTextOf(focus, "Tester's Focus")
        if build.itemsTab:IsItemValidForSlot(new("Item"):Item(text), "Weapon 2") then return text end
      end
    end
  end
  return ""
end
-- a staff in Weapon 1 and a focus in Weapon 2; answers the text of another staff ("" when the data has no such pair)
function holdStaffAndFocus()
  local staffs = namesOf("Staff", true)
  for _, name in ipairs(namesOf("Staff", false)) do staffs[#staffs + 1] = name end
  local foci = namesOf("Focus", false)
  if #staffs < 2 or #foci == 0 then return "" end
  wear("Weapon 1", baseTextOf(staffs[1], "Tester's Staff"))
  wear("Weapon 2", baseTextOf(foci[1], "Tester's Focus"))
  fullNow()
  return baseTextOf(staffs[2], "Tester's Other Staff")
end
function setCustomMods(text)
  build.configTab.input.customMods = text
  build.configTab:BuildModList()
  build.buildFlag = true
  fullNow()
end
-- a bow in Weapon 1 and a quiver in Weapon 2; answers the text of a one-handed weapon that fits Weapon 1 beside the bow
function holdBowAndQuiver()
  local bows, quivers = namesOf("Bow", false), namesOf("Quiver", false)
  for _, name in ipairs(namesOf("Bow", true)) do bows[#bows + 1] = name end
  for _, name in ipairs(namesOf("Quiver", true)) do quivers[#quivers + 1] = name end
  table.sort(bows)
  table.sort(quivers)
  if #bows == 0 or #quivers == 0 then return "" end
  wear("Weapon 1", baseTextOf(bows[1], "Tester's Bow"))
  wear("Weapon 2", baseTextOf(quivers[1], "Tester's Quiver"))
  fullNow()
  local names = {}
  for name, base in pairs(bases()) do
    if not base.armour and not base.flask and not base.charm and base.type ~= "Bow" and base.type ~= "Quiver"
      and base.tags and base.tags.onehand and not base.tags.twohand and (data.weaponTypeInfo[base.type] or {}).oneHand then
      names[#names + 1] = name
    end
  end
  table.sort(names)
  for _, name in ipairs(names) do
    local text = baseTextOf(name, "Tester's One-Hander")
    if build.itemsTab:IsItemValidForSlot(new("Item"):Item(text), "Weapon 1") then return text end
  end
  return ""
end
function flaskBaseName()
  local names = {}
  for name, base in pairs(bases()) do if base.flask then names[#names + 1] = name end end
  table.sort(names)
  return names[1]
end
`;

describe("checkItem", { skip: !clone && "POB2_CLONE is not set" }, () => {
  let pob;
  let skills;
  let classes;
  const call = (name, request) =>
    JSON.parse(pob.engine.call(name, request === undefined ? undefined : JSON.stringify(request)));
  const run = (code) => pob.engine.run(code, "=test");
  const damageOf = (stats) => Math.max(stats.TotalDPS ?? 0, stats.CombinedDPS ?? 0);
  const state = () => run("return stateText()");
  const check = (text, slot) => call("checkItem", { text, ...(slot && { slot }) });
  const refusal = (request, sentence) =>
    assert.throws(
      () => pob.engine.call("checkItem", JSON.stringify(request)),
      (e) => String(e?.message ?? e).includes(sentence),
    );
  const clipboard = (slot, title, change) =>
    run(`return clipboardOf(${JSON.stringify(slot)}, ${JSON.stringify(title)}, ${change ?? "nil"})`);

  const builds = [];
  const makeBuild = (cls, gemType, withWeapon) => {
    const plain = skills
      .filter(
        (s) =>
          s.gemType === gemType &&
          s.minLevel <= 20 &&
          !s.tags.some((t) => UTILITY.includes(t)) &&
          (withWeapon ? s.weaponTypes.some((w) => w !== "None") : s.weaponTypes.length === 0),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
    const fits = plain.filter(
      (s) => s.attribute === null || cls[s.attribute] === Math.max(cls.str, cls.dex, cls.int),
    );
    for (const skill of (fits.length > 0 ? fits : plain).slice(0, 12)) {
      const request = { className: cls.name, level: LEVEL, skill: skill.id, supports: 0, gear: true };
      const b = call("createBuild", request);
      if (damageOf(b.stats) > 0) return { cls, skill, request };
    }
    throw new Error(`no ${gemType} with a figure for ${cls.name}`);
  };

  before(async () => {
    const manifest = JSON.parse(readFileSync(join(app, "src", "engine", "pob-manifest.json"), "utf8"));
    ({ pob } = await pobEngine({ clone, manifest }));
    pob.engine.run(HELPERS, "=helpers");
    skills = call("listSkills");
    classes = run("return classList()")
      .split("\n")
      .map((line) => {
        const [name, str, dex, int] = line.split(",");
        return { name, str: +str, dex: +dex, int: +int };
      });
    const most = (key) => classes.reduce((best, c) => (c[key] > best[key] ? c : best));
    builds.push({ label: "caster", ...makeBuild(most("int"), "Spell", false) });
    builds.push({ label: "attack", ...makeBuild(most("str"), "Attack", true) });
  });

  const hold = (entry) => call("createBuild", entry.request);

  it("a copy of the worn ring gives two blocks with the same numbers; slot limits it to one", () => {
    for (const entry of builds) {
      hold(entry);
      const text = clipboard("Ring 1", "Tester's Find");
      const answer = check(text);
      const rings = answer.slots.filter((s) => s.slot.startsWith("Ring"));
      assert.deepEqual(answer.slots.map((s) => s.slot).sort(), ["Ring 1", "Ring 2"], entry.label);
      assert.equal(answer.item.name, "Tester's Find");
      assert.equal(answer.item.rarity, "RARE");
      assert.equal(answer.ownItems, false);
      const ring1 = rings.find((s) => s.slot === "Ring 1");
      assert.equal(damageOf(ring1.after), damageOf(ring1.before), `damage ${entry.label}`);
      assert.equal(ring1.after.TotalEHP, ring1.before.TotalEHP, `survival ${entry.label}`);
      assert.deepEqual(ring1.replaces, { name: ring1.replaces.name, assumed: true });
      const only = check(text, "Ring 2");
      assert.equal(only.slots.length, 1);
      assert.equal(only.slots[0].slot, "Ring 2");
    }
  });

  it("with a changed line the numbers equal wearing the item and calculating in full", () => {
    for (const entry of builds) {
      hold(entry);
      const text = clipboard("Ring 1", "Tester's Find", 7);
      const block = check(text, "Ring 1").slots[0];
      const full = run(`return wearText("Ring 1", ${JSON.stringify(text)})`)
        .split("|")
        .map(Number);
      assert.equal(damageOf(block.after), full[0], `damage ${entry.label}`);
      assert.equal(block.after.TotalEHP, full[1], `survival ${entry.label}`);
    }
  });

  it("leaves the build unchanged, also after a refusal and on the way with a full calculation", () => {
    for (const entry of builds) {
      hold(entry);
      const before = state();
      check(clipboard("Ring 1", "Tester's Find", 3));
      assert.equal(state(), before, `after a check ${entry.label}`);
      assert.throws(() =>
        pob.engine.call("checkItem", JSON.stringify({ text: "Rarity: Rare\nTester's Find\nNo Such Base" })),
      );
      assert.equal(state(), before, `after a refusal ${entry.label}`);
      const granting = run('return grantingText("Weapon 1")');
      if (granting === "") continue;
      const answer = check(granting, "Weapon 1");
      assert.equal(state(), before, `after a full calculation ${entry.label}`);
      const block = answer.slots[0];
      assert.equal(typeof block.grantsSkill, "string", "the weapon grants a skill");
      const full = run(`return wearText("Weapon 1", ${JSON.stringify(granting)}, ${block.twoHandedOffhand})`)
        .split("|")
        .map(Number);
      assert.equal(damageOf(block.after), full[0], `full damage ${entry.label}`);
      assert.equal(state(), before, `after the helper ${entry.label}`);
    }
  });

  it("a one-handed type the misc calculator does not list keeps the off-hand, as wearing it does", () => {
    for (const entry of builds) {
      hold(entry);
      const text = run("return unlistedOneHandText()");
      const held = run("return tostring(holdOffhand())");
      if (text === "" || held !== "true") continue;
      const block = check(text, "Weapon 1").slots[0];
      assert.equal(block.twoHandedOffhand, false, `no off-hand line ${entry.label}`);
      const full = run(`return wearText("Weapon 1", ${JSON.stringify(text)}, false)`)
        .split("|")
        .map(Number);
      assert.equal(damageOf(block.after), full[0], `damage ${entry.label}`);
      assert.equal(block.after.TotalEHP, full[1], `survival ${entry.label}`);
      return;
    }
    assert.fail("no build could hold such an item and an off-hand");
  });

  const full = (slot, text, offhandOff) =>
    run(`return wearText(${JSON.stringify(slot)}, ${JSON.stringify(text)}, ${offhandOff})`)
      .split("|")
      .map(Number);
  const sameAsWearing = (block, slot, text, offhandOff, label) => {
    const worn = full(slot, text, offhandOff);
    assert.equal(damageOf(block.after), worn[0], `damage ${label}`);
    assert.equal(block.after.TotalEHP, worn[1], `survival ${label}`);
    const resistances = block.resistancesAfter.reduce((sum, r) => sum + r.total, 0);
    assert.equal(resistances, worn[2], `resistances ${label}`);
  };

  it("keeps the skill groups in their order after a full calculation", () => {
    let tried = 0;
    for (const entry of builds) {
      call("createBuild", { ...entry.request, companions: true });
      // A made build may wear a weapon that grants a skill (the gear choice decides, so it differs between game versions); when
      // it does not, a sceptre that grants one is put in the off-hand: the group PoB2 makes for it is then a granted group
      // that a full calculation takes out and appends again.
      let granting = run('return grantingText("Weapon 1")');
      let slot = "Weapon 1";
      if (granting === "" || run("return tostring(grantedGroupCount())") === "0") {
        granting = run("return holdGrantingOffhand()");
        slot = "Weapon 2";
        if (granting === "" || run("return tostring(grantedGroupCount())") === "0") continue;
      }
      const before = state();
      const block = check(granting, slot).slots[0];
      if (slot === "Weapon 1") assert.equal(typeof block.grantsSkill, "string", entry.label);
      assert.equal(state(), before, `groups and main group after a full calculation ${entry.label}`);
      tried += 1;
    }
    assert.ok(tried > 0, "no build had a granted group");
  });

  it("measures by a full calculation when the held item grants a skill and the pasted one does not", () => {
    let tried = 0;
    for (const entry of builds) {
      hold(entry);
      const focus = run("return holdGrantingOffhand()");
      if (focus === "") continue;
      const before = state();
      const block = check(focus, "Weapon 2").slots[0];
      assert.equal(state(), before, `unchanged ${entry.label}`);
      sameAsWearing(block, "Weapon 2", focus, false, entry.label);
      tried += 1;
    }
    assert.ok(tried > 0, "no build could hold a sceptre that grants a skill");
  });

  it("uses PoB2's off-hand exceptions: a focus stays beside a staff with Instruments of Power", () => {
    hold(builds[0]);
    const staff = run("return holdStaffAndFocus()");
    if (staff === "") return assert.fail("no staffs and focus in the data");
    const without = check(staff, "Weapon 1").slots[0];
    assert.equal(without.twoHandedOffhand, true, "the focus comes off without the keystone");
    sameAsWearing(without, "Weapon 1", staff, true, "without");
    run('setCustomMods("You can equip a focus while wielding a staff")');
    const kept = check(staff, "Weapon 1").slots[0];
    assert.equal(kept.twoHandedOffhand, false, "the focus stays");
    sameAsWearing(kept, "Weapon 1", staff, false, "with");
    run('setCustomMods("")');
  });

  it("a quiver comes off when a weapon that is not a bow goes into Weapon 1", () => {
    hold(builds[0]);
    const text = run("return holdBowAndQuiver()");
    if (text === "") return assert.fail("no bow, quiver and one-handed weapon in the data");
    const block = check(text, "Weapon 1").slots[0];
    assert.equal(block.quiverOff, true);
    assert.equal(block.twoHandedOffhand, false, "a one-handed weapon is not a two-handed one");
    sameAsWearing(block, "Weapon 1", text, true, "quiver");
  });

  it("refuses with the engine's sentences", () => {
    const entry = builds[0];
    hold(entry);
    refusal({ text: "" }, "Paste the text of an item first.");
    refusal({ text: "   \n " }, "Paste the text of an item first.");
    refusal({ text: "x".repeat(10001) }, "This text is too long for one item.");
    refusal(
      { text: "Rarity: Rare\nTester's Find\nNo Such Base" },
      "Path of Building 2 does not recognise this item. Copy it in the game with Ctrl+C",
    );
    const ring = clipboard("Ring 1", "Tester's Find");
    refusal(
      { text: `${ring}\n--------\nUnidentified` },
      "Identify this item first: an unidentified item has no lines to measure.",
    );
    const flask = run("return flaskBaseName()");
    refusal(
      { text: `Item Class: Flasks\nRarity: Rare\nTester's Flask\n${flask}\n--------\nItem Level: 40` },
      "Flasks, charms and jewels cannot be checked yet.",
    );
    refusal({ text: ring, slot: "Helmet" }, "This build has no place for this item.");
  });

  it("names a line PoB2 does not calculate", () => {
    hold(builds[0]);
    const text = `${clipboard("Ring 1", "Tester's Find")}\nTester's whimsy grants nothing at all`;
    const block = check(text, "Ring 1").slots[0];
    assert.ok(
      block.notCalculated.includes("Tester's whimsy grants nothing at all"),
      JSON.stringify(block.notCalculated),
    );
  });

  it("reports the level the item asks for and the build's level", () => {
    hold(builds[0]);
    const text = clipboard("Ring 1", "Tester's Find").replace(/Requires: Level \d+/, "Requires: Level 100");
    const block = check(text, "Ring 1").slots[0];
    assert.equal(block.levelRequirement, 100);
    assert.equal(block.characterLevel, LEVEL);
  });

  it("does not change what rankUniques answers", () => {
    hold(builds[0]);
    const before = pob.engine.call("rankUniques", JSON.stringify({ slots: ["Ring 1"], limit: 6 }));
    check(clipboard("Ring 1", "Tester's Find", 3));
    assert.equal(pob.engine.call("rankUniques", JSON.stringify({ slots: ["Ring 1"], limit: 6 })), before);
  });
});
