-- Commands for the engine. The host calls engine_api.<name>(text) and gets text back (JSON where it is structured).
-- Loaded by the host after dialect.lua, report.lua and prelude.lua are in /engine/. Working directory: <pob2>/src.
dofile("/engine/prelude.lua")
local report = dofile("/engine/report.lua")

engine_api = {}

-- PoB2's copyTableSafe (Modules/Common.lua) with one change: it writes the copy with rawset. With `preserveMeta` the
-- copy gets the metatable of the original before it is filled. A parent proxy of a class object (Common.lua `new`) is
-- its own metatable and has `__newindex = object`, so PoB2's plain assignments land in the original object instead of
-- the copy. PassiveSpec:SwitchAttributeNode copies a tree node that way on every load and every setTree: the mod lists
-- of the node's options then grow with each copy, about fourfold per load, until the memory is full (seen as
-- "not enough memory" inside a frame after a few loads, in about half of the engine starts).
-- PoB2 defines its own function when Common.lua loads, so this one is put in its place at that moment (engine_api.start).
-- Candidate for a pull request to PoB2; until then this stays a shim from outside.
local fixedCopyTableSafe
do
  local subTableMap = {}
  function fixedCopyTableSafe(tbl, noRecurse, preserveMeta, isSubTable)
    local out = {}
    if not noRecurse then subTableMap[tbl] = out end
    if preserveMeta then setmetatable(out, getmetatable(tbl)) end
    for k, v in pairs(tbl) do
      if not noRecurse and type(v) == "table" then
        rawset(out, k, subTableMap[v] or fixedCopyTableSafe(v, false, preserveMeta, true))
      else
        rawset(out, k, v)
      end
    end
    if not noRecurse and not isSubTable then wipeTable(subTableMap) end
    return out
  end
end

-- PoB2 runs each frame in a protected call (Launch.lua OnFrame) and only shows an error as a prompt: the call goes on and
-- returns the state it had before, or a half-built one (for example after "not enough memory" while the host could not
-- grow the memory). The prompt keeps the first error and never goes away, so once it is set, every command fails with
-- that message and none returns numbers of an earlier state.
local function checkHealthy()
  local msg = __mainObject__ and __mainObject__.promptMsg
  if msg then
    msg = tostring(msg):gsub("%^x%x%x%x%x%x%x", ""):gsub("%^%d", ""):gsub("\nPress Enter.*$", "")
    error("PoB2 reported an error and its state cannot be trusted: " .. msg, 0)
  end
end

-- The sentence for a build PoB2 calculated nothing for (mainOutput stays nil, for example when the build asks for a tree
-- version PoB2 does not know): the tree version the build asks for and the newest one PoB2 knows, when both are known.
local askedTreeVersion = nil -- the tree version of the last XML loaded (PoB2 may not keep it when it fails)
local function noResult()
  local msg = "Path of Building 2 gave no result for this build."
  local ok, asks = pcall(function() return askedTreeVersion or (build.spec and build.spec.treeVersion) end)
  local knows = latestTreeVersion
  if ok and type(asks) == "string" and type(knows) == "string" and asks ~= knows then
    msg = msg .. " The build asks for tree version " .. asks .. ", Path of Building 2 knows " .. knows .. "."
  end
  error(msg, 0)
end

local function recalculate()
  checkHealthy()
  build.buildFlag = true
  runCallback("OnFrame")
  checkHealthy()
  if type(build.calcsTab and build.calcsTab.mainOutput) ~= "table" then noResult() end
end

-- The quest reward values a checkpoint with `questsUpTo` overwrote in the held build's configuration, by variable name (see
-- questApply). Whatever replaces the held build (loadBuild, createBuild, usableSkills) sets it to nil without writing anything:
-- the values belong to the old build.
local questSaved = nil

-- Time spent in translating and compiling PoB2's Lua files since `start` began, as JSON (ms; the number of files).
function engine_api.compileTimes()
  local t = engine_dialect.time
  return string.format('{"translateMs":%.1f,"compileMs":%.1f,"files":%d,"translated":%d,"translatedBytes":%d}', t.translateMs,
    t.compileMs, t.files, t.translated, t.translatedBytes)
end

-- Starts PoB2 headless. Returns {"startMs": n, "translateMs": n, "compileMs": n, "files": n}: the whole start-up and
-- the parts of it spent in the dialect translation and in compiling (the rest is running PoB2's start-up code).
function engine_api.start()
  wasm_setenv("CI", "true") -- keeps PoB2 from loading its mod cache (HeadlessWrapper)
  arg = { [0] = "engine" } -- Main.lua reads the command line
  package.path = "../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
  local t = engine_dialect.time
  t.translateMs, t.compileMs, t.files, t.translated, t.translatedBytes = 0, 0, 0, 0, 0
  local t0 = wasm_now()
  -- While PoB2 loads, its definition of copyTableSafe is replaced by the corrected one the moment it is assigned, so that
  -- no copy is ever made with PoB2's version (the start-up itself copies tree nodes).
  setmetatable(_G, {
    __newindex = function(globals, key, value)
      if key == "copyTableSafe" then value = fixedCopyTableSafe end
      rawset(globals, key, value)
    end,
  })
  local started, failure = pcall(dofile, "HeadlessWrapper.lua")
  setmetatable(_G, nil)
  if not started then error(failure, 0) end
  if copyTableSafe ~= fixedCopyTableSafe then error("PoB2 did not take the corrected copyTableSafe", 0) end
  if not build then error("PoB2 did not start: " .. tostring(__mainObject__ and __mainObject__.promptMsg), 0) end
  local ms = wasm_now() - t0
  return string.format('{"startMs":%.0f,"translateMs":%.1f,"compileMs":%.1f,"files":%d,"translated":%d,"translatedBytes":%d}', ms,
    t.translateMs, t.compileMs, t.files, t.translated, t.translatedBytes)
end

-- ---- JSON text for the replies (numbers with %.17g, so that nothing is lost) ----

local function jstr(s)
  return '"' .. tostring(s):gsub('[%c"\\]', function(c)
    return c == '"' and '\\"' or c == "\\" and "\\\\" or string.format("\\u%04x", c:byte())
  end) .. '"'
end

local function jlist(t)
  local out = {}
  for i, v in ipairs(t) do out[i] = type(v) == "number" and string.format("%.17g", v) or jstr(v) end
  return "[" .. table.concat(out, ",") .. "]"
end

-- Unique items the planner wears as an input of a made build (request field `uniques`, see U.parse further down). The functions
-- of U are defined where the unique commands are; the table is here so that the gear code above them can call them.
-- A worn unique carries `uniqueID` = U.MARK: PoB2 keeps that field in the build file (the line "Unique ID:"), and no real item
-- has it (a character import writes a hexadecimal id there), so after a save and a load the item is still told as the planner's.
local U = { MARK = "planner-unique" }

-- Whether an equipped item is one the planner made for the slot: its own rare ("Gear <slot>", crafted) or a unique it wore.
function U.isWorn(item) return item.rarity == "UNIQUE" and item.uniqueID == U.MARK end
function U.isOwn(slotName, item)
  if item.crafted and item.title == "Gear " .. slotName then return true end
  return U.isWorn(item)
end

local function sortedKeys(t)
  local keys = {}
  for k in pairs(t) do keys[#keys + 1] = k end
  table.sort(keys)
  return keys
end

local function stats() return report.json(build.calcsTab.mainOutput, report.stats) end

-- ---- reading the state of the build ----

local REPLACED_FIELDS = { "overlay", "icon", "dn", "sd", "mods", "modKey", "modList", "keystoneMod", "activeEffectImage",
  "reminderText" }
local ATTRIBUTES = { "strength", "dexterity", "intelligence" }
local ATTRIBUTE_BY_NAME = { Strength = "strength", Dexterity = "dexterity", Intelligence = "intelligence" }
local ATTRIBUTE_INDEX = { strength = 1, dexterity = 2, intelligence = 3 }

-- Node ids as the "nodes" attribute of a saved build lists them (granted free nodes are left out), sorted.
local function allocatedNodes(spec)
  local ids = {}
  for id, node in pairs(spec.allocNodes) do
    if not (node.isGrantedPassive and node.isFreeAllocate) then ids[#ids + 1] = id end
  end
  table.sort(ids)
  return ids
end

-- {"1":[ids],"2":[ids]}: the passive points of each weapon set.
local function weaponSets(spec)
  local sets = {}
  for id, node in pairs(spec.allocNodes) do
    local mode = node.allocMode
    if mode and mode ~= 0 and not (node.isGrantedPassive and node.isFreeAllocate) then
      sets[mode] = sets[mode] or {}
      table.insert(sets[mode], id)
    end
  end
  local out = {}
  for _, mode in ipairs(sortedKeys(sets)) do
    table.sort(sets[mode])
    out[#out + 1] = string.format('"%d":%s', mode, jlist(sets[mode]))
  end
  return "{" .. table.concat(out, ",") .. "}", sets
end

-- {"nodeId":"strength",...}: the attribute chosen on each attribute node.
local function attributeChoices(spec)
  local out = {}
  for _, id in ipairs(sortedKeys(spec.hashOverrides)) do
    local node = spec.hashOverrides[id]
    local name = node.isAttribute and ATTRIBUTE_BY_NAME[node.dn]
    if name then out[#out + 1] = string.format('"%d":"%s"', id, name) end
  end
  return "{" .. table.concat(out, ",") .. "}"
end

-- What an active skill is for, from PoB2's own skill types of its effect (no list of skill names anywhere): the first match of
-- trigger (Meta, Triggers), curse (AppliesCurse), mark (Mark), offering (Offering), buff (Persistent), movement (Travel,
-- Movement), minion (Minion, CreatesMinion, SummonsTotem, CreatesCompanion), damage (Damage, Attack, DamageOverTime), else "other".
local ROLE_RULES = {
  { "trigger", { "Meta", "Triggers" } }, { "curse", { "AppliesCurse" } }, { "mark", { "Mark" } }, { "offering", { "Offering" } },
  { "buff", { "Persistent" } }, { "movement", { "Travel", "Movement" } },
  { "minion", { "Minion", "CreatesMinion", "SummonsTotem", "CreatesCompanion" } },
  { "damage", { "Damage", "Attack", "DamageOverTime" } },
}

local function roleOf(effect)
  local types = effect and effect.skillTypes or {}
  local names = {}
  for t in pairs(types) do
    if SkillTypeName[t] then names[SkillTypeName[t]] = true end
  end
  for _, rule in ipairs(ROLE_RULES) do
    for _, name in ipairs(rule[2]) do
      if names[name] then return rule[1] end
    end
  end
  return "other"
end

-- Whether a socket group of a build the planner made is a helper skill: any group other than the main one that PoB2 did not make
-- itself for a skill granted by an item or the tree (those carry `source`, `sourceItem` or `sourceNode`, which the build file
-- keeps). That holds after a build is saved and loaded again, where no Lua field survives; the planner's own groups are the main
-- skill's and the helpers'. The helper's role is the role of its first gem.
-- Only in a build whose equipped items are all the planner's (ownGear's test); a build without gear is told by the field
-- `plannerCompanion` the choice sets, which a reload loses.
local function plannerGear()
  local any = false
  for slotName, control in pairs(build.itemsTab.slots) do
    local item = build.itemsTab.items[control.selItemId]
    if item then
      if not U.isOwn(slotName, item) then return false end
      any = true
    end
  end
  return any
end

-- The label of the trigger skill's group. PoB2 keeps a group's label in the build file, so a build that is loaded again still
-- tells it: a group with this label that is not the main group is the trigger skill (see isTriggerGroup).
local TRIGGER_LABEL = "Trigger skill"

-- Whether the group is the trigger skill's: marked by chooseTrigger, or (after a load) labelled so and not the main group, which
-- restores the mark (id, name, gem level; the figure is lost).
local function isTriggerGroup(group, index)
  if group.plannerTrigger then return true end
  if group.label ~= TRIGGER_LABEL or index == (build.mainSocketGroup or 1) then return false end
  local first = group.gemList and group.gemList[1]
  local gem = first and data.gems[first.gemId]
  if not gem then return false end
  group.plannerTrigger = { id = first.gemId, name = gem.name, gemLevel = first.level or 1 }
  return true
end

local function isCompanionGroup(group, index)
  if isTriggerGroup(group, index) then return false end
  if index == (build.mainSocketGroup or 1) or group.source or group.sourceItem or group.sourceNode then return false end
  local first = group.gemList and group.gemList[1]
  if not (first and data.gems[first.gemId]) then return false end
  return group.plannerCompanion ~= nil or plannerGear()
end

local function companionRoleOf(group)
  local gem = data.gems[group.gemList[1].gemId]
  return roleOf(gem.grantedEffect)
end

-- What the group of the main active skill holds, per group: index, label, enabled, skills (display names), and the cheap
-- parts of the build's own reading: role (of the group's active skill), gemLevel (of its gem), supports ([{id,name,tier}]),
-- spirit (what the group's active skills reserve in the last full calculation), companion (the role it was chosen for when
-- the planner chose it as a helper skill, else null).
local function skillGroups()
  local out = {}
  local calcs = build.calcsTab.calcs
  local env = build.calcsTab.mainEnv
  local running = env and env.player and env.player.activeSkillList or {}
  for i, group in ipairs(build.skillsTab.socketGroupList) do
    local skills = {}
    for _, active in ipairs(group.displaySkillList or {}) do
      local ok, name = pcall(calcs.getActiveSkillDisplayName, active)
      skills[#skills + 1] = ok and name or "?"
    end
    local active = group.displaySkillList and group.displaySkillList[group.mainActiveSkill or 1]
    local role = active and active.activeEffect and roleOf(active.activeEffect.grantedEffect)
    -- the level the gem was given (srcInstance); the effect's own `level` also holds the levels items and the tree add
    local gemLevel = active and active.activeEffect and ((active.activeEffect.srcInstance and active.activeEffect.srcInstance.level) or active.activeEffect.level)
    local supports = {}
    for _, gem in ipairs(group.gemList or {}) do
      local data_ = gem.gemData
      if data_ and data_.grantedEffect and data_.grantedEffect.support and gem.enabled ~= false then
        supports[#supports + 1] = string.format('{"id":%s,"name":%s,"tier":%d}', jstr(gem.gemId or ""), jstr(data_.name or "?"), data_.Tier or 0)
      end
    end
    local spirit = 0
    for _, skill in ipairs(running) do
      if skill.socketGroup == group then spirit = spirit + (skill.skillData and skill.skillData.SpiritReservedBase or 0) end
    end
    out[#out + 1] = string.format('{"index":%d,"label":%s,"enabled":%s,"skills":%s,"role":%s,"gemLevel":%s,"supports":[%s],"spirit":%s,"companion":%s}', i,
      jstr(group.displayLabel or group.label or ""), group.enabled and "true" or "false", jlist(skills),
      role and jstr(role) or "null", type(gemLevel) == "number" and string.format("%d", gemLevel) or "null", table.concat(supports, ","),
      string.format("%.17g", spirit), isCompanionGroup(group, i) and jstr(companionRoleOf(group)) or "null")
  end
  return "[" .. table.concat(out, ",") .. "]"
end

local function ascendancyName(spec)
  local name = spec.curAscendClassName
  return (name == nil or name == "None") and "" or name
end

-- {"extra":n,"freeNodes":[ids]}: what PoB2's own point count (Build.lua EstimatePlayerProgress, PassiveSpec.lua
-- CountAllocNodes) needs besides the tree: the points mods grant ("Grants N Passive Skill Points", mainOutput.ExtraPoints)
-- and the allocated nodes that cost nothing (isFreeAllocate: free passives, passives granted by items).
local function points()
  local free = {}
  for id, node in pairs(build.spec.allocNodes) do
    if node.isFreeAllocate then free[#free + 1] = id end
  end
  table.sort(free)
  local extra = build.calcsTab.mainOutput.ExtraPoints
  return string.format('{"extra":%s,"freeNodes":%s}', string.format("%.17g", type(extra) == "number" and extra or 0),
    jlist(free))
end

-- The main skill's `skillUse` (report.skillUse) as JSON: what it needs and how it reaches enemies; "null" without a main skill.
local function skillUseJson()
  local env = build.calcsTab.mainEnv
  local main = env and env.player and env.player.mainSkill
  local effect = main and main.activeEffect and main.activeEffect.grantedEffect
  if not effect then return "null" end
  local use = report.skillUse(effect, build.calcsTab.mainOutput, SkillTypeName)
  local num = function(v) return v and string.format("%.17g", v) or "null" end
  return string.format('{"castTime":%s,"cooldown":%s,"reach":%s,"needs":%s,"description":%s}', num(use.castTime), num(use.cooldown),
    jlist(use.reach), jlist(use.needs), use.description and jstr(use.description) or "null")
end

local function describe()
  local spec = build.spec
  local use = skillUseJson()
  return string.format(
    '{"className":%s,"ascendancyName":%s,"level":%d,"nodes":%s,"weaponSetNodes":%s,"attributeChoices":%s,"skillGroups":%s,"mainSkillGroup":%d,"stats":%s,"points":%s,"skillUse":%s}',
    jstr(spec.curClassName), jstr(ascendancyName(spec)), build.characterLevel, jlist(allocatedNodes(spec)),
    (weaponSets(spec)), attributeChoices(spec), skillGroups(), build.mainSocketGroup or 1, stats(), points(), use)
end

-- PoB2's own point count as "used,ascendancyUsed,weaponSet1,weaponSet2,extra,max" (for the tests and engine-ids):
-- the passive points PoB2 charges are used minus the smaller weapon set; the maximum is 99 + quest points + extra.
local PASSIVE_POINTS_BASE = 99 -- the 99 of PoB2's Build.lua EstimatePlayerProgress (usedMax = 99 + weapon set points + extra)
local MAX_LEVEL = 100 -- the highest level PoB2's EstimatePlayerProgress and createBuild accept
function engine_api.countPoints()
  local used, asc, _, _, w1, w2 = build.spec:CountAllocNodes()
  local extra = build.calcsTab.mainOutput.ExtraPoints or 0
  return string.format("%d,%d,%d,%d,%.17g,%.17g", used, asc, w1, w2, extra, PASSIVE_POINTS_BASE + build.maxWeaponSets + extra)
end

-- ---- commands ----

-- PoB2 starts with a garbage-collector pause of 400 (a new cycle when the heap is four times its live size). Every
-- calculation leaves garbage (about half a MiB per candidate, much more per setTree), so the heap swings up to four times
-- the live data and the WebAssembly memory, which never shrinks, settles high: 859 MB on mercenary-gemling-1 and 763 MB on
-- druid-oracle after 200 setTree calls and 2,000 candidates. With a pause of 150 it settles at 476 MB on the mercenary builds and at 476 to 667 MB on druid-oracle (where it lands
-- depends on when the collector happens to run); a pause of 100
-- gives 571 to 667 MB and a full collection after every setTree 571 MB, at 15 to 20 percent more time per setTree (measured
-- on a loaded machine, so +-5 percent of that is noise); 150 costs 4 to 13 percent per setTree and about 1 to 3 percent per
-- candidate. The pause is set once, when the first build is loaded or created.
local pauseSet = false
local function collectorPause()
  if pauseSet then return end
  collectgarbage("setpause", 150)
  pauseSet = true
end

-- Loads a build from XML, calculates, and returns what the build holds: class, ascendancy, level, passive nodes (also
-- per weapon set), attribute choices, skill groups, the main skill group and the stats.
function engine_api.loadBuild(xml)
  checkHealthy()
  collectorPause()
  questSaved = nil
  askedTreeVersion = xml:match('<Spec[^>]-treeVersion="([^"]*)"')
  loadBuildFromXML(xml, "engine")
  recalculate()
  return describe()
end

local json -- dkjson, from PoB2's runtime

-- Class and ascendancy names of a request to the ids of PoB2's tree (the ascendancy id is 0 for none). Errors name what is unknown.
local function resolveClass(tree, className, ascendName)
  local classId = tree.classNameMap[className]
  if not classId then error("unknown class: " .. tostring(className), 0) end
  local ascendClassId = 0
  if ascendName and ascendName ~= "" and ascendName ~= "None" then
    ascendClassId = nil
    for id, ascend in pairs(tree.classes[classId].classes) do
      if id ~= 0 and ascend.name == ascendName then ascendClassId = id end
    end
    if not ascendClassId then error("unknown ascendancy: " .. tostring(ascendName), 0) end
  end
  return classId, ascendClassId
end

-- Replaces the passive tree: {className, ascendancyName, level, nodes, attributeChoices, weaponSetNodes?}. Items, skills
-- and configuration stay. Weapon-set points of nodes that are still in the list stay as they were, unless
-- weaponSetNodes ({"1":[ids],"2":[ids]}) says otherwise. A level turns the automatic level off.
-- Returns {"stats":...,"unknownNodes":[ids PoB2's tree does not have]}.
-- What setTree does with a decoded request; also what checkpoint does for its tree. Returns the reply text and the ids PoB2's
-- tree does not have. Everything that can be refused (the class, the ascendancy, an attribute) is checked before the build changes.
local function applyTree(req)
  local spec = build.spec
  local tree = spec.tree

  local classId, ascendClassId = resolveClass(tree, req.className, req.ascendancyName)

  local weaponSetOf = {}
  if req.weaponSetNodes then
    for set, ids in pairs(req.weaponSetNodes) do
      for _, id in ipairs(ids) do weaponSetOf[id] = tonumber(set) end
    end
  else
    for id, node in pairs(spec.allocNodes) do
      if node.allocMode and node.allocMode ~= 0 then weaponSetOf[id] = node.allocMode end
    end
  end

  -- attribute nodes back to their plain state, then the chosen ones switched
  local choices = {}
  for id, name in pairs(req.attributeChoices or {}) do
    choices[tonumber(id)] = name
    if not ATTRIBUTE_INDEX[name] then error("unknown attribute: " .. tostring(name), 0) end
  end
  for id in pairs(spec.hashOverrides) do
    local node = spec.nodes[id]
    if node then
      -- ReplaceNode wrote these onto the node; without them the node shows the tree's own values again
      for _, field in ipairs(REPLACED_FIELDS) do rawset(node, field, nil) end
    end
  end
  spec.hashOverrides = {}
  for id, name in pairs(choices) do
    local index
    for i, a in ipairs(ATTRIBUTES) do if a == name then index = i end end
    if not index then error("unknown attribute: " .. tostring(name), 0) end
    spec:SwitchAttributeNode(id, index)
  end

  local hashList, unknown = {}, {}
  for _, id in ipairs(req.nodes or {}) do
    hashList[#hashList + 1] = id
    if not spec.nodes[id] then unknown[#unknown + 1] = id end
  end
  local masteries = {}
  for id, effect in pairs(spec.masterySelections) do masteries[id] = effect end
  spec.allocSubgraphNodes = {}
  spec:ImportFromNodeList(nil, classId, ascendClassId, spec.curSecondaryAscendClassId or 0, hashList, weaponSetOf,
    spec.hashOverrides, masteries)
  spec.allocSubgraphNodes = {}

  if req.level then
    build.characterLevel = math.max(1, math.min(100, math.floor(req.level)))
    build.characterLevelAutoMode = false
  end
  recalculate()
  return '{"stats":' .. stats() .. ',"unknownNodes":' .. jlist(unknown) .. ',"points":' .. points() .. "}", unknown
end

function engine_api.setTree(text)
  checkHealthy()
  json = json or require("dkjson")
  return (applyTree(assert(json.decode(text))))
end

-- Points the group's main active skill at one that has a damage figure. A group can hold more than one active skill: a totem
-- gem carries the skill its totem uses as a second one, which holds the figure. The skill the group already points at stays
-- when it has a figure; otherwise the first active skill with a figure is taken, else the first. The group must be the main
-- group of the build.
local function chooseMainActive(group)
  local count = group.displaySkillList and #group.displaySkillList or 0
  if count < 2 then return end
  local function figureWith(k)
    group.mainActiveSkill = k
    group.mainActiveSkillCalcs = k
    recalculate()
    return report.figure(build.calcsTab.mainOutput)
  end
  local current = group.mainActiveSkill or 1
  if figureWith(current) > 0 then return end
  for k = 1, count do
    if k ~= current and figureWith(k) > 0 then return end
  end
  figureWith(1)
end

-- Chooses the skill group the numbers refer to (1-based, as in the skill groups of loadBuild).
function engine_api.setMainSkill(text)
  local index = tonumber(text)
  local count = #build.skillsTab.socketGroupList
  if not index or index < 1 or index > count or index ~= math.floor(index) then
    error("no skill group " .. tostring(text) .. " (the build has " .. count .. ")", 0)
  end
  build.mainSocketGroup = index
  recalculate()
  chooseMainActive(build.skillsTab.socketGroupList[index])
  return '{"stats":' .. stats() .. ',"points":' .. points() .. "}"
end

-- The build as PoB2 saves it (XML text).
function engine_api.exportBuild()
  checkHealthy()
  return assert(build:SaveDB("engine"))
end

-- Same numbers as "CHECK Key=value" lines, for the comparison with LuaJIT.
function engine_api.loadBuildLines(xml)
  checkHealthy()
  questSaved = nil
  askedTreeVersion = xml:match('<Spec[^>]-treeVersion="([^"]*)"')
  loadBuildFromXML(xml, "engine")
  recalculate()
  return report.lines(build.calcsTab.mainOutput)
end

-- A build saved on another passive tree than the one on screen, converted to that tree the way the Tree tab's "Convert" does it
-- (TreeTab:ConvertAllToVersion: a new PassiveSpec of that version takes over the old one's undo state, and what the new tree
-- lacks falls away). It is a command of its own: loadBuild answers as before for every caller, the app asks this one first for
-- an import. Takes {"xml":text,"to":version?} (`to` is a tree folder like "1_0", default the newest PoB2 knows) and answers
-- {"converted":bool,"from":version,"to":version,"held":number of points the build had,"dropped":[ids],"names":[up to 12 names
-- of the dropped],"xml":text}; `xml` is the build as PoB2 saves it after the conversion, or the request's own text
-- when nothing was converted (no Spec, the newest version already, a version PoB2 does not know: loadBuild says what is wrong).
-- The held build is replaced by the loaded one, like loadBuild does.
function engine_api.convertBuildXml(text)
  checkHealthy()
  json = json or require("dkjson")
  local request = assert(json.decode(text))
  local xml = request.xml
  if type(xml) ~= "string" then error("xml must be the build's text", 0) end
  local from = xml:match('<Spec[^>]-treeVersion="([^"]*)"')
  local to = request.to or latestTreeVersion
  local unchanged = '{"converted":false,"from":' .. (from and jstr(from) or "null") .. ',"to":' .. (to and jstr(to) or "null") ..
    ',"held":0,"dropped":[],"names":[],"xml":' .. jstr(xml) .. "}"
  if not from or not to or from == to or not treeVersions[from] or not treeVersions[to] then return unchanged end
  collectorPause()
  questSaved = nil
  askedTreeVersion = from
  loadBuildFromXML(xml, "engine")
  recalculate()
  local before = {}
  for _, spec in ipairs(build.treeTab.specList) do
    for id, node in pairs(spec.allocNodes) do
      if node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then before[id] = node.dn or tostring(id) end
    end
  end
  local held = 0
  for _ in pairs(before) do held = held + 1 end
  build.treeTab:ConvertAllToVersion(to)
  askedTreeVersion = to
  recalculate()
  local kept = {}
  for _, spec in ipairs(build.treeTab.specList) do
    for id in pairs(spec.allocNodes) do kept[id] = true end
  end
  local ids = {}
  for id in pairs(before) do if not kept[id] then ids[#ids + 1] = id end end
  table.sort(ids)
  local names = {}
  for i = 1, math.min(#ids, 12) do names[i] = before[ids[i]] end
  return '{"converted":true,"from":' .. jstr(from) .. ',"to":' .. jstr(to) .. ',"held":' .. held .. ',"dropped":' .. jlist(ids) .. ',"names":' ..
    jlist(names) .. ',"xml":' .. jstr(assert(build:SaveDB("engine"))) .. "}"
end

-- Paths PoB2 opened (relative to the working directory) and paths it only probed, as JSON.
function engine_api.fileLog()
  local function list(set)
    local t = {}
    for p in pairs(set) do t[#t + 1] = p end
    table.sort(t)
    for i, p in ipairs(t) do t[i] = '"' .. p:gsub('[%c"\\]', function(c) return string.format("\\u%04x", c:byte()) end) .. '"' end
    return "[" .. table.concat(t, ",") .. "]"
  end
  return '{"opened":' .. list(FILELOG) .. ',"probed":' .. list(PROBELOG) .. "}"
end

-- ---- evaluating candidates without changing the build (PoB2's misc calculator, Calcs.lua getMiscCalculator) ----
-- The calculator rebuilds the calculation environment per call (no CALCS pass, no breakdowns, no skill lists for the UI), so it
-- is cheaper than setTree, and it leaves the build alone. It is not fetched once and kept: every command asks the calculations
-- tab for the current one (CalcsTab:BuildOutput makes a new one on each recalculation), so one that setTree, loadBuild or
-- setMainSkill made stale is never used.

local function calculator()
  checkHealthy()
  local calcFunc, calcBase = build.calcsTab:GetMiscCalculator()
  if not calcFunc then error("the build has not been calculated", 0) end
  return calcFunc, calcBase
end

local function nodeSet(ids, what)
  local set, list = {}, {}
  if ids ~= nil and type(ids) ~= "table" then error(what .. " must be a list of node ids", 0) end
  for _, id in ipairs(ids or {}) do
    local node = type(id) == "number" and build.spec.nodes[id]
    if not node then
      -- a build held on an older tree than the newest does not know the newest tree's nodes: the app converts such a build on
      -- import (convertBuildXml); the hint is for a caller that did not
      local held = build.spec.treeVersion
      local hint = ""
      if held and latestTreeVersion and held ~= latestTreeVersion then
        hint = " (the build is held on passive tree " .. held .. ", older than the newest, " .. latestTreeVersion ..
          "; import it again so that it is converted)"
      end
      error("unknown node id in " .. what .. ": " .. tostring(id) .. hint, 0)
    end
    if not set[node] then
      set[node] = true
      list[#list + 1] = node
    end
  end
  return set, list
end

-- Runs `body` with PoB2's view mode set to "CALCS" (so the numbers and the time do not depend on the tab the user has open:
-- in "TREE" the calculator adds a roll-up over all skills to every call) and puts the mode back, also after an error.
local function withCalcsView(body, ...)
  local mode = build.viewMode
  build.viewMode = "CALCS"
  local ok, a, b = pcall(body, ...)
  build.viewMode = mode
  if not ok then error(a, 0) end
  return a, b
end

-- Calculates once with `add` nodes added and `remove` nodes removed (lists of node objects). Returns the output table of the
-- calculation (owned by the call; read it before the next one). The tree is as the build holds it: nodes added get no weapon
-- set (allocMode 0), attribute nodes have the choice the build holds for them. `useFullDPS` asks for the FullDPS roll-up.
-- The calculator sets allocMode = 0 on every node it adds that has none (CalcSetup.lua); that is undone here.
local function calculate(calcFunc, addList, removeList, useFullDPS)
  local addSet, removeSet = {}, {}
  local unset = {}
  for _, node in ipairs(addList) do
    addSet[node] = true
    if node.allocMode == nil then unset[#unset + 1] = node end
  end
  for _, node in ipairs(removeList) do removeSet[node] = true end
  -- a fresh override per call: the calculator writes into it (extraJewelFuncs, conditions)
  local override = {}
  if next(addSet) then override.addNodes = addSet end
  if next(removeSet) then override.removeNodes = removeSet end
  local ok, out = pcall(calcFunc, override, useFullDPS)
  for _, node in ipairs(unset) do node.allocMode = nil end
  if not ok then error(out, 0) end
  return out
end

-- ---- attribute nodes ----
-- An attribute node holds one of three choices (strength, dexterity, intelligence). PoB2 stores the choice by copying the node
-- (PassiveSpec:SwitchAttributeNode into spec.hashOverrides) and writes the copy's mods onto the spec's node once it is allocated
-- (ReplaceNode, BuildAllDependsAndPaths). A candidate that adds an attribute node names the choice in `attributes`; the calculator
-- gets a private copy of the node with the choice's mods: a shallow copy of the spec's node (its `linked` stays shared, nothing
-- is deep-copied) on which ReplaceNode and ProcessStats write the replaced fields. ReplaceNode assigns fields only; ProcessStats
-- builds new `mods`/`modList` and may split lines of `sd` in place, so `sd` is a copy of the option's. Neither the spec's node nor
-- the tree's options are changed. The copies are kept per node and choice while the spec's tree and node stay the same.
local attributeCopies = { tree = nil, byKey = {} }

local function attributeCopy(base, choice)
  local index = ATTRIBUTE_INDEX[choice]
  if not index then error("unknown attribute: " .. tostring(choice), 0) end
  if attributeCopies.tree ~= build.spec.tree then attributeCopies = { tree = build.spec.tree, byKey = {} } end
  local key = base.id .. ":" .. index
  local entry = attributeCopies.byKey[key]
  if entry and entry.base == base then
    entry.copy.alloc = false
    entry.copy.allocMode = 0
    return entry.copy
  end
  local option = build.spec.tree.nodes[base.id].options[index]
  local copy = {}
  for k, v in pairs(base) do rawset(copy, k, v) end
  setmetatable(copy, getmetatable(base))
  build.spec:ReplaceNode(copy, option)
  local lines = {}
  for i, line in ipairs(option.sd or {}) do lines[i] = line end
  copy.sd = lines
  build.spec.tree:ProcessStats(copy)
  copy.alloc = false
  copy.allocMode = 0
  attributeCopies.byKey[key] = { base = base, copy = copy }
  return copy
end

-- ---- connectivity ----
-- The ids of the nodes that are connected to a start: members is {[id] = node}; roots are the class and ascendancy start nodes
-- and the nodes that are free; a node reaches through a neighbour it may path through (PassiveSpec:CanPathThroughAllocMode: a node
-- outside the weapon sets uses only such nodes, a weapon-set node also its own set).
local function reachedFrom(members)
  local reached, queue = {}, {}
  for id, node in pairs(members) do
    if node.type == "ClassStart" or node.type == "AscendClassStart" or node.isFreeAllocate then
      reached[id] = true
      queue[#queue + 1] = node
    end
  end
  local i = 1
  while i <= #queue do
    local other = queue[i]
    i = i + 1
    local otherMode = other.allocMode or 0
    for _, l in ipairs(other.linked or {}) do
      local n = members[l.id]
      if n and not reached[l.id] then
        local mode = n.allocMode or 0
        if otherMode == 0 or (mode > 0 and otherMode == mode) then
          reached[l.id] = true
          queue[#queue + 1] = n
        end
      end
    end
  end
  return reached
end

-- The node lists of one candidate, checked: ids must exist (an error); an added node must not be allocated and a removed one
-- must be (errors). Returns the lists of nodes to add (attribute nodes as private copies with the choice of `c.attributes`) and
-- to remove and, when the candidate cannot be calculated, a text that says why. Refused: an added attribute node without a
-- choice, and a removal that is not complete. The calculator takes away only what it is told to, so a removal that leaves nodes
-- hanging loose would give numbers that no tree has. Complete means: every allocated node that is connected to a start before and
-- not after the change (nodes added count as connected, they are checked by the caller's own path) is in `remove`; and the
-- nodes PoB2 lists in `node.depends` (transitively) are in it unless the change keeps them connected. The walk is needed
-- because `depends` does not list weapon-set nodes that hang on a removed node.
local function candidateNodes(c)
  if type(c) ~= "table" then error("a candidate is {add:[ids], remove:[ids]}", 0) end
  local attributes = c.attributes
  if attributes ~= nil and type(attributes) ~= "table" then error("attributes must be {nodeId: choice}", 0) end
  local addSet, addBase = nodeSet(c.add, "add")
  local removeSet, removeList = nodeSet(c.remove, "remove")
  local allocated = build.spec.allocNodes
  for _, node in ipairs(removeList) do
    if not allocated[node.id] then error("node " .. node.id .. " is not allocated and cannot be removed", 0) end
  end
  for _, node in ipairs(addBase) do
    if allocated[node.id] then error("node " .. node.id .. " is already allocated", 0) end
    if removeSet[node] then error("node " .. node.id .. " is both added and removed", 0) end
  end
  for key in pairs(attributes or {}) do
    local node = build.spec.nodes[tonumber(key)]
    if not node then error("unknown node id in attributes: " .. tostring(key), 0) end
    if not (node.isAttribute and addSet[node]) then
      error("attributes names node " .. tostring(key) .. ", which is not an attribute node in add", 0)
    end
  end
  local addList, refusal = {}, nil
  for _, node in ipairs(addBase) do
    if node.isAttribute then
      local choice = attributes and attributes[tostring(node.id)]
      if choice == nil then
        refusal = refusal or ("node " .. node.id .. " is an attribute node; name its choice in attributes (strength, dexterity or intelligence)")
        addList[#addList + 1] = node
      else
        addList[#addList + 1] = attributeCopy(node, choice)
      end
    else
      addList[#addList + 1] = node
    end
  end

  -- completeness of the removal, and the connection of what is added
  if #removeList > 0 or #addBase > 0 then
    local before, after = {}, {}
    for id, node in pairs(allocated) do
      before[id] = node
      if not removeSet[node] then after[id] = node end
    end
    for _, node in ipairs(addBase) do after[node.id] = node end
    local reachedBefore, reachedAfter = reachedFrom(before), reachedFrom(after)
    -- setTree drops a node that no walk from the start reaches (one that hangs on a node held without a connection, or on a
    -- weapon-set node, which conducts only within its own set); the calculator would count it
    local loose = {}
    for _, node in ipairs(addBase) do
      if not reachedAfter[node.id] then loose[#loose + 1] = node.id end
    end
    table.sort(loose)
    if #loose > 0 and not refusal then
      refusal = "added nodes are not connected to the start (setTree would drop them): " .. table.concat(loose, ",")
    end
    local missing, seen = {}, {}
    local function need(node)
      if not seen[node] and not removeSet[node] and not reachedAfter[node.id] then
        seen[node] = true
        missing[#missing + 1] = node.id
      end
    end
    for id, node in pairs(allocated) do
      if reachedBefore[id] and not reachedAfter[id] then need(node) end
    end
    -- transitively: what hangs on a dependent hangs on the node too, although PoB2 does not always list it there
    local queue, i = {}, 1
    for _, node in ipairs(removeList) do queue[#queue + 1] = node end
    local done = {}
    while queue[i] do
      local node = queue[i]
      i = i + 1
      for _, dependent in ipairs(node.depends or {}) do
        if not done[dependent] and not removeSet[dependent] then
          done[dependent] = true
          need(dependent)
          queue[#queue + 1] = dependent
        end
      end
    end
    table.sort(missing)
    if #missing > 0 and not refusal then
      refusal = "remove is incomplete: these nodes hang on removed ones and must be removed too: " .. table.concat(missing, ",")
    end
  end
  return addList, removeList, refusal
end

-- Candidate classes the calculator does not model like setTree: nil when the candidate can be evaluated, else the reason.
-- The test engine/test/evaluate.test.mjs holds the evidence for each entry (the report of the evaluate step names the keys).
local UNSUPPORTED = {}

-- A node that grants a skill ("Grants Skill: Summon Infernal Hound"). The skill's group is made in the base calculation, so the
-- calculator keeps its damage and effects when the node is removed and has none when the node is added; setTree has them as the
-- tree says (measured: TotalDPS 3.20 M against 2.59 M on a build whose proposal removed such a node).
local function grantsSkill(node)
  if node.grantedSkills and #node.grantedSkills > 0 then return true end
  for _, line in ipairs(node.sd or {}) do
    if tostring(line):find("^Grants Skill") then return true end
  end
  return false
end

local function unsupported(addList, removeList)
  for _, list in ipairs({ addList, removeList }) do
    for _, node in ipairs(list) do
      local why = UNSUPPORTED[node.type]
      if why then return why end
      if grantsSkill(node) then
        return "node " .. node.id .. " grants a skill; the calculator does not add or take away the skill (use setTree)"
      end
    end
  end
  -- A node whose mods let other nodes be allocated without a connection (Entwined Realities): taking it away makes setTree drop
  -- nodes that hang on nothing else, and `node.depends` does not name them. Only setTree gives their numbers.
  for _, node in ipairs(removeList) do
    if tostring(node.modKey):find("AllocateFromNodeRadius", 1, true) then
      return "node " .. node.id .. " lets other nodes be allocated without a connection; its removal drops nodes that evaluate cannot see (use setTree)"
    end
  end
end

local function evaluateOne(calcFunc, c)
  local addList, removeList, why = candidateNodes(c)
  why = why or unsupported(addList, removeList)
  if why then return nil, why end
  return report.json(calculate(calcFunc, addList, removeList, false), report.stats)
end

-- {"add":[ids],"remove":[ids]} -> {"stats":{...}}. The build, its tree and its numbers are as before. `remove` must be complete:
-- the calculator does not take nodes away that only hang on the removed ones, so the caller lists them too (PoB2 does the same
-- with `node.depends`); an incomplete list is refused with the missing ids. An added node that no walk from the start reaches
-- (through nodes outside the weapon sets) is refused, as is a node that grants a skill, added or removed. The point budget is
-- not checked. Added nodes sit in no weapon set. Unknown ids, a node added that is allocated and a node removed that is not
-- are errors.
function engine_api.evaluate(text)
  json = json or require("dkjson")
  local calcFunc = calculator()
  local c = assert(json.decode(text))
  local stats, why = withCalcsView(evaluateOne, calcFunc, c)
  if not stats then error("cannot evaluate this candidate: " .. why, 0) end
  return '{"stats":' .. stats .. "}"
end

-- {"candidates":[{add,remove},...]} -> {"results":[stats|null,...],"errors":[{"index":i,"message":...}]}: one fetch of the
-- calculator for all. A candidate of an unsupported class, or one whose calculation fails, gives null (and an entry in
-- "errors"); a malformed candidate (unknown id, ...) fails the whole call.
function engine_api.evaluateMany(text)
  json = json or require("dkjson")
  local calcFunc = calculator()
  local req = assert(json.decode(text))
  local results, errors = {}, {}
  local prepared = {}
  for i, c in ipairs(req.candidates or {}) do
    local ok, a, b, refusal = pcall(candidateNodes, c)
    if not ok then error("candidate " .. (i - 1) .. ": " .. tostring(a), 0) end
    prepared[i] = { a, b, refusal }
  end
  withCalcsView(function()
    for i, p in ipairs(prepared) do
      local why = p[3] or unsupported(p[1], p[2])
      if why then
        results[i] = "null"
        errors[#errors + 1] = string.format('{"index":%d,"message":%s}', i - 1, jstr(why))
      else
        local ok, out = pcall(calculate, calcFunc, p[1], p[2], false)
        if ok then
          results[i] = report.json(out, report.stats)
        else
          results[i] = "null"
          errors[#errors + 1] = string.format('{"index":%d,"message":%s}', i - 1, jstr(out))
        end
      end
    end
  end)
  return '{"results":[' .. table.concat(results, ",") .. '],"errors":[' .. table.concat(errors, ",") .. "]}"
end

-- The nodes nodePower calculates when it gets no list: every node of the normal tree and of the build's own ascendancy that is
-- not a start node, ascending by id.
local function defaultPowerNodes()
  local nodes = {}
  local ascendancy = build.spec.curAscendClassName
  for _, node in pairs(build.spec.nodes) do
    local own = node.ascendancyName == nil or node.ascendancyName == ascendancy
    if own and node.type ~= "ClassStart" and node.type ~= "AscendClassStart" then nodes[#nodes + 1] = node end
  end
  table.sort(nodes, function(a, b) return a.id < b.id end)
  return nodes
end

-- PoB2's filter for the heat map (CalcsTab.lua PowerBuilder) plus the kinds evaluate refuses: unallocated, has mods, not granted,
-- not behind an ascendancy node that is not taken.
local function hasPower(node, grantedPassives)
  if
    build.spec.allocNodes[node.id]
    or node.modKey == ""
    or grantedPassives[node.id]
    or UNSUPPORTED[node.type]
    or grantsSkill(node)
  then
    return false
  end
  for _, unlockId in ipairs(node.unlockConstraint and node.unlockConstraint.nodes or {}) do
    local unlock = build.spec.nodes[unlockId]
    if unlock and unlock.ascendancyName and not unlock.alloc then return false end
  end
  return true
end

-- {"stat":"TotalDPS","nodeIds":[...]?,"attributes":false?} -> {"base":{stats},"power":{"<id>":number}}. The value of a node is the stat of the build
-- with that single node added minus the stat of the build, read as PoB2 reads it for its heat map (data.powerStatList
-- GetFromOutput: player and minion damage added for the damage stats). `stat` is one of the stat keys, or "FullDPS" (then the
-- roll-up over all skills is calculated). No path to the node is added. Without nodeIds: every unallocated node of the normal
-- tree and of the build's own ascendancy. Left out of the answer: nodes without mods, nodes the build already holds or gets
-- granted, nodes behind an ascendancy node not taken (PoB2's own filter, CalcsTab.lua PowerBuilder), and the kinds in
-- UNSUPPORTED. "attributes" is the power of taking one attribute node with each choice (null when none is free, or when the request says
-- "attributes": false). Nodes with the same mod text are calculated once. Unknown ids are an error.
function engine_api.nodePower(text)
  json = json or require("dkjson")
  local calcFunc, calcBase = calculator()
  local req = assert(json.decode(text))
  local stat = req.stat
  local known = stat == "FullDPS"
  for _, k in ipairs(report.stats) do if k == stat then known = true end end
  if not known then error("unknown stat: " .. tostring(stat), 0) end
  local entry = { stat = stat }
  local getFromOutput = data.powerStatList.GetFromOutput
  local baseValue = getFromOutput(calcBase, entry)

  local nodes
  if req.nodeIds ~= nil then
    local _, list = nodeSet(req.nodeIds, "nodeIds")
    nodes = list
    table.sort(nodes, function(a, b) return a.id < b.id end)
  else
    nodes = defaultPowerNodes()
  end

  local grantedPassives = build.calcsTab.mainEnv.grantedPassives
  local values, cache, power = {}, {}, {}
  withCalcsView(function()
    for _, node in ipairs(nodes) do
      local eligible = hasPower(node, grantedPassives)
      if eligible then
        local key = node.modKey
        if cache[key] == nil then
          local out = calculate(calcFunc, { node }, {}, stat == "FullDPS")
          cache[key] = getFromOutput(out, entry) - baseValue
        end
        local v = cache[key]
        power[#power + 1] = string.format('"%d":%s', node.id, (v == v and v ~= math.huge and v ~= -math.huge) and string.format("%.17g", v) or "null")
      end
    end
  end)
  -- one unallocated attribute node stands for all of them (they share the same three options; the engine test checks it)
  local representative
  for _, node in pairs(req.attributes == false and {} or build.spec.nodes) do
    if node.isAttribute and not build.spec.allocNodes[node.id] and (not representative or node.id < representative.id) then
      representative = node
    end
  end
  local attributes = "null"
  if representative then
    local parts = {}
    withCalcsView(function()
      for _, choice in ipairs(ATTRIBUTES) do
        local out = calculate(calcFunc, { attributeCopy(representative, choice) }, {}, stat == "FullDPS")
        local v = getFromOutput(out, entry) - baseValue
        parts[#parts + 1] = string.format('"%s":%s', choice, (v == v and v ~= math.huge and v ~= -math.huge) and string.format("%.17g", v) or "null")
      end
    end)
    attributes = "{" .. table.concat(parts, ",") .. "}"
  end
  return '{"base":' .. report.json(calcBase, report.stats) .. ',"power":{' .. table.concat(power, ",") .. '},"attributes":' .. attributes .. "}"
end

-- No calculation: {"groups":[[id,...],...]}, the nodes nodePower calculates from its default list (same filter) grouped by their
-- mod text (`modKey`), so that nodes of one group have the same power. Ids ascending inside a group, groups ordered by their
-- first id. Attribute nodes have no mods and are not in it.
function engine_api.powerGroups()
  checkHealthy()
  local grantedPassives = build.calcsTab.mainEnv.grantedPassives
  local byKey, groups = {}, {}
  for _, node in ipairs(defaultPowerNodes()) do
    if hasPower(node, grantedPassives) then
      local group = byKey[node.modKey]
      if not group then
        group = {}
        byKey[node.modKey] = group
        groups[#groups + 1] = group
      end
      group[#group + 1] = node.id
    end
  end
  local out = {}
  for i, group in ipairs(groups) do out[i] = "[" .. table.concat(group, ",") .. "]" end
  return '{"groups":[' .. table.concat(out, ",") .. "]}"
end

-- ---- a build from nothing: listSkills and createBuild ----
-- Everything here reads PoB2's own tables at run time (data.gems, data.itemBases, data.itemMods, data.rares); nothing of them is
-- copied into this file.

local ATTRIBUTE_ORDER = { "str", "dex", "int" }
local ATTRIBUTE_KEY = { strength = "str", dexterity = "dex", intelligence = "int" }

-- The gem level an active skill gem starts at. A skill gem is made from an uncut gem of at least the level PoB2 names as the gem's
-- `Tier` (data.gems), so an active skill with a Tier above 1 whose levels hold that level starts there and cannot be used before
-- the character level that gem level asks for; every other gem starts at its lowest level. (A support gem's `Tier` is its rank,
-- not a gem level: supports always start at their lowest level.)
local function firstGemLevel(gem, effect)
  local lowest
  for level in pairs(effect.levels) do
    if type(level) == "number" and (not lowest or level < lowest) then lowest = level end
  end
  local tier = gem.Tier
  if not effect.support and type(tier) == "number" and tier > 1 and effect.levels[tier] then return tier end
  return lowest
end

-- The skill gems a player can choose as a main skill: active (not support), not a default attack (Tier 0: granted by
-- weapons and items) and not hidden from the skill list. Each entry also keeps the gem and its granted effect. Sorted by name,
-- then id. Static for the loaded data, so computed once.
local playerSkillList
local function playerSkills()
  if playerSkillList then return playerSkillList end
  local list = {}
  for id, gem in pairs(data.gems) do
    local effect = gem.grantedEffect
    if effect and effect.levels and next(effect.levels) and not effect.support and not (gem.tags and gem.tags.support)
      and gem.Tier ~= 0 and not effect.hideFromSideBar then
      local firstLevel = firstGemLevel(gem, effect)
      local attribute, best = nil, 0
      for _, a in ipairs(ATTRIBUTE_ORDER) do
        local weight = gem["req" .. a:sub(1, 1):upper() .. a:sub(2)] or 0
        if weight > best then attribute, best = a, weight end
      end
      -- every attribute that ties for the largest requirement (a gem that needs strength and dexterity alike has both)
      local attributes = {}
      for _, a in ipairs(ATTRIBUTE_ORDER) do
        local weight = gem["req" .. a:sub(1, 1):upper() .. a:sub(2)] or 0
        if best > 0 and weight == best then attributes[#attributes + 1] = a end
      end
      local weaponTypes = {}
      for name in pairs(effect.weaponTypes or {}) do weaponTypes[#weaponTypes + 1] = name end
      table.sort(weaponTypes)
      list[#list + 1] = { id = id, gem = gem, effect = effect, name = gem.name, tags = sortedKeys(gem.tags or {}),
        weaponTypes = weaponTypes, minLevel = effect.levels[firstLevel].levelRequirement or 0, attribute = attribute,
        attributes = attributes }
    end
  end
  table.sort(list, function(a, b)
    if a.name ~= b.name then return a.name < b.name end
    return a.id < b.id
  end)
  playerSkillList = list
  return list
end

-- [{id,name,gemType,tags,weaponTypes,minLevel,attribute}]: `id` is the key of PoB2's gem table, `minLevel` the character level
-- the gem's first usable level needs (the level it starts at, see firstGemLevel), `attribute` its main attribute ("str", "dex", "int") or null (the first when several tie),
-- `attributes` all the attributes that tie for the largest requirement (empty when the gem needs none).
function engine_api.listSkills()
  checkHealthy()
  local out = {}
  for i, s in ipairs(playerSkills()) do
    out[i] = string.format('{"id":%s,"name":%s,"gemType":%s,"tags":%s,"weaponTypes":%s,"minLevel":%d,"attribute":%s,"attributes":%s}',
      jstr(s.id), jstr(s.name), s.gem.gemType and jstr(s.gem.gemType) or "null", jlist(s.tags), jlist(s.weaponTypes), s.minLevel,
      s.attribute and jstr(s.attribute) or "null", jlist(s.attributes))
  end
  return "[" .. table.concat(out, ",") .. "]"
end

-- The highest level of a gem whose requirement the character level meets, within the gem's natural maximum (the rule of
-- PoB2's "character level" gem level mode, SkillsTab:ProcessGemLevel, without switching the mode). A character level below
-- the first level's requirement gets the first level; never a level below the one the gem starts at (firstGemLevel), and the
-- build then says the skill cannot be used yet (madeReply).
local function gemLevelFor(gem, effect, characterLevel)
  local maxLevel = gem.naturalMaxLevel or math.huge
  local first = firstGemLevel(gem, effect)
  local best
  for level, data_ in pairs(effect.levels) do
    if level >= first and level <= maxLevel and (data_.levelRequirement or 0) <= characterLevel and (not best or level > best) then best = level end
  end
  return best or first
end

local function entryOfGem(id, what)
  local gem = type(id) == "string" and data.gems[id]
  if not gem then error("unknown " .. what .. " gem: " .. tostring(id), 0) end
  return gem, gem.grantedEffect
end

-- ---- assumed gear ----

-- The three assumptions about how good a character's gear is. `range` is the roll within each modifier's range ({range:x} of
-- PoB2's item text, kept as text); at most `prefixes` prefixes and `suffixes` suffixes; `below` is how many tiers below the best
-- the level allows each ordinary stat is (resistances, template stats), `belowPicked` the same for the stats chosen by
-- measurement (see rareParts: "the best the level allows" is the highest mod level up to level / MOD_LEVEL_DIVISOR that the
-- base can spawn; N tiers below is the entry N places further down the list of that group and type by mod level, the last one
-- when fewer exist); `resists` is the number of elemental resistance suffixes on each armour and jewellery piece (they come
-- first and count towards `suffixes`; see RESISTANCE_GROUPS); `picks` is how many of the free places the choice by measurement
-- may fill (chooseGear; the places left take the template's mods); the last pieces carry one more resistance so that fire, cold
-- and lightning come out even (see equipGear); `sockets` is the number of rune sockets the helmet, gloves and boots are assumed to
-- have, `socketsBody` the body armour's (never more than the base's socket limit; no other slot has any), and `runeBelow` how many
-- places below the best resistance rune the character level allows the runes put in them are (see fillRunes).
-- starter: what drops while levelling and in the first maps; typical: solid gear after some weeks, bought cheaply or crafted
-- simply; strong: what level-100 ladder characters wear (measured on three ladder builds on 30 November 2026: six stats per
-- rare piece, many at the best tier, rolls well above the middle).
local GEAR_TIERS = {
  starter = { below = 3, belowPicked = 3, range = "0.25", prefixes = 2, suffixes = 2, resists = 1, picks = 1,
    sockets = 1, socketsBody = 1, runeBelow = 1 },
  typical = { below = 2, belowPicked = 1, range = "0.5", prefixes = 3, suffixes = 2, resists = 1, picks = 3,
    sockets = 1, socketsBody = 2, runeBelow = 1 },
  strong = { below = 1, belowPicked = 0, range = "0.8", prefixes = 3, suffixes = 3, resists = 1, picks = 4,
    sockets = 2, socketsBody = 2, runeBelow = 0 },
}

-- The tier one step better than a tier (the guide's "Upgrade first" line asks what a piece of the next tier would bring); the
-- best tier has none. Keyed by the tier table itself.
local NEXT_GEAR_TIER = { [GEAR_TIERS.starter] = GEAR_TIERS.typical, [GEAR_TIERS.typical] = GEAR_TIERS.strong }

-- The choice of the mods by measurement (chooseGear): a mod group counts only when it raises the damage figure or the total
-- effective hit points of its piece by at least this ratio (0.01 is one per cent), and the pieces are measured in this order
-- (the slot names of PoB2): weapon, off-hand, helmet, body armour, gloves, boots, amulet, rings, belt; a piece's ranking holds at
-- most GEAR_RANKING_MAX groups.
local GEAR_PICK_MIN = 0.01
local GEAR_RANKING_MAX = 8
local GEAR_PIECE_ORDER = { "Weapon 1", "Weapon 2", "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt" }

-- The pieces the cap suffix step may change (see capSuffixes), in the order that only breaks ties between equally good candidates:
-- the pieces whose other suffixes rarely carry damage come first. CAP_SUFFIX_TRIALS is how many candidates per element are tried
-- for real, best measured first.
local CAP_SUFFIX_ORDER = { "Body Armour", "Boots", "Helmet", "Gloves", "Belt", "Amulet", "Ring 1", "Ring 2" }
local CAP_SUFFIX_TRIALS = 3

-- The mod groups of the fire, cold and lightning resistance suffixes (PoB2's item mod data), in the order the pieces take them.
local RESISTANCE_GROUPS = { "FireResistance", "ColdResistance", "LightningResistance" }

-- The highest modifier level an item of a character level can have is level / MOD_LEVEL_DIVISOR.
local MOD_LEVEL_DIVISOR = 0.8

local ARMOUR_BY_ATTRIBUTE = { str = "Armour", dex = "Evasion", int = "Energy Shield" }
local ARMOUR_SLOTS = { { "Helmet", "Helmet" }, { "Body Armour", "Body Armour" }, { "Gloves", "Gloves" }, { "Boots", "Boots" } }
local JEWELLERY_SLOTS = { { "Amulet", "Amulet" }, { "Ring 1", "Ring" }, { "Ring 2", "Ring" }, { "Belt", "Belt" } }
local ELEMENTS = { fire = true, cold = true, lightning = true, chaos = true, physical = true }

-- Item bases. Up to PoB2's "same name base types" change (upstream #2652) `data.itemBases` was keyed by the base's name; since
-- then it is keyed by GGG's base type id, the name is `base.name`, and bases that share a name are listed in
-- `data.itemBasesByName`. The code here keeps the key of `data.itemBases` as its handle of a base (the name on the older
-- commits, so their answers stay the same) and reads the name and the item text through these helpers.
local function baseLabel(key)
  local base = data.itemBases[key]
  return base and base.name or key
end

-- The base PoB2 resolves a name to (its default among bases that share the name).
local function baseByName(name)
  if data.getItemBase then return data.getItemBase(name) end
  return data.itemBases[name]
end

-- The key of the base an item was parsed with.
local function baseKeyOf(item)
  return item.base and item.base.id or item.baseName
end

-- The base line of an item text for a base key: the name, and where other bases share the name the line PoB2 itself writes
-- to tell them apart ("Base Type Id: <id>", read back by its parser).
local function baseText(key)
  local base = data.itemBases[key]
  if not (base and base.name) then return key end
  local same = data.itemBasesByName and data.itemBasesByName[base.name]
  if same and #same > 1 then return base.name .. "\nBase Type Id: " .. key end
  return base.name
end

-- A base a player can find as a plain item: no runes in it (runeforged, runemastered), not marked not_for_sale or demigods, and
-- for jewellery none that changes the number of modifiers or grants a skill.
local function plainBase(name, base, allowSkill)
  if base.tags.runeforged or base.tags.not_for_sale or base.tags.demigods or name:find("^Runemastered") then return false end
  local implicit = base.implicit or ""
  if implicit:find("Modifiers? allowed") or (not allowSkill and implicit:find("Grants Skill")) then return false end
  return true
end

-- The base of `baseType` (optionally of `subType`) with the highest level requirement up to `level`; equal ones: the
-- alphabetically first.
local function bestBase(baseType, level, subType, allowSkill)
  local bestName, bestLabel, best
  for name, base in pairs(data.itemBases) do
    local label = baseLabel(name)
    if base.type == baseType and (not subType or base.subType == subType) and (base.req.level or 0) <= level
      and plainBase(label, base, allowSkill) then
      local req = base.req.level or 0
      if not best or req > best or (req == best and (label < bestLabel or (label == bestLabel and name < bestName))) then
        bestName, bestLabel, best = name, label, req
      end
    end
  end
  return bestName, best
end

-- The `count` bases of `baseType` (optionally of `subType`) with the highest level requirement up to `level`, in the order of
-- bestBase: the highest requirement first, equal ones alphabetically.
local function bestBases(baseType, level, subType, allowSkill, count)
  local list = {}
  for name, base in pairs(data.itemBases) do
    local label = baseLabel(name)
    if base.type == baseType and (not subType or base.subType == subType) and (base.req.level or 0) <= level
      and plainBase(label, base, allowSkill) then
      list[#list + 1] = { name = name, label = label, req = base.req.level or 0 }
    end
  end
  table.sort(list, function(a, b)
    if a.req ~= b.req then return a.req > b.req end
    if a.label ~= b.label then return a.label < b.label end
    return a.name < b.name
  end)
  for i = #list, count + 1, -1 do list[i] = nil end
  return list
end

-- The affix tiers of a mod group: group name -> mods of that group, in an affix table (cached per table).
local groupsOfAffixes = setmetatable({}, { __mode = "k" })
local function modsByGroup(affixes)
  local index = groupsOfAffixes[affixes]
  if not index then
    index = {}
    for id, mod in pairs(affixes) do
      if mod.group and (mod.type == "Prefix" or mod.type == "Suffix") then
        index[mod.group] = index[mod.group] or {}
        table.insert(index[mod.group], { id = id, mod = mod })
      end
    end
    groupsOfAffixes[affixes] = index
  end
  return index
end

-- The text of the rare templates (Data/Rares.lua) that fit a base: same base type and sub type, not a magic item. Each
-- is {name, lines of affix ids}. Parsed once.
local rareTemplateList
local function rareTemplates()
  if rareTemplateList then return rareTemplateList end
  rareTemplateList = {}
  for _, raw in ipairs(data.rares) do
    local lines = {}
    for line in raw:gmatch("[^\n]+") do lines[#lines + 1] = line end
    local base = baseByName(lines[2] or "")
    if base then
      local affixes = {}
      for i = 3, #lines do
        local kind, id = lines[i]:match("^(%a+): (%S+)$")
        if (kind == "Prefix" or kind == "Suffix") and id ~= "None" then affixes[#affixes + 1] = { kind = kind, id = id } end
      end
      table.insert(rareTemplateList, { name = lines[1], baseType = base.type, subType = base.subType, affixes = affixes })
    end
  end
  return rareTemplateList
end

-- The template for a base: the one whose name shares most words with the skill's damage types ("elemental" counts for fire,
-- cold and lightning); equal ones: the first in the file.
local function templateFor(base, skillTags)
  local best, bestScore
  for _, template in ipairs(rareTemplates()) do
    if template.baseType == base.type and template.subType == base.subType then
      local score = 0
      for word in template.name:lower():gmatch("%a+") do
        if skillTags[word] and ELEMENTS[word] then score = score + 1 end
        if word == "elemental" and (skillTags.fire or skillTags.cold or skillTags.lightning) then score = score + 1 end
      end
      if not bestScore or score > bestScore then best, bestScore = template, score end
    end
  end
  return best
end

-- The pieces of a rare item for a base at a character level: the affix groups of the matching template, each the tier's
-- number of tiers below the best that an item of this level can have (mod level up to level / 0.8) and the base can spawn, rolled
-- and limited as the tier says. `resist` holds the resistance suffixes (an element the base cannot spawn is skipped, and
-- never more than the tier's suffix places), `templ` the template's groups in the template's order (no limit applied, a
-- group once), `groups` the sorted names of every group the base can carry and `pickOf(group, type, below)` the mod of a
-- group and type the level allows and the base can spawn, `below` places under the best (default the tier's `below`; ties: the lowest id). An entry is
-- {id, kind = "Prefix" | "Suffix", group, why}.
local function rareParts(slotName, baseName, level, skillTags, tier, resistGroups)
  local base = data.itemBases[baseName]
  local probe = new("Item"):Item("Gear " .. slotName .. "\n" .. baseText(baseName) .. "\nCrafted: true\n", "RARE", true)
  if not base or probe.base ~= base or not probe.affixes then
    error("PoB2 did not accept the item base " .. baseLabel(baseName), 0)
  end
  local template = templateFor(base, skillTags)
  local maxModLevel = math.floor(level / MOD_LEVEL_DIVISOR)
  local limits = { Prefix = tier.prefixes, Suffix = tier.suffixes }
  -- the mods of a group and type the level allows and the base can spawn, the highest mod level first (ties: the lowest id)
  local function ordered(group, modType)
    local list = {}
    for _, candidate in ipairs(modsByGroup(probe.affixes)[group] or {}) do
      local m = candidate.mod
      if m.type == modType and m.level <= maxModLevel and probe:GetModSpawnWeight(m) > 0 then list[#list + 1] = candidate end
    end
    table.sort(list, function(a, b)
      if a.mod.level ~= b.mod.level then return a.mod.level > b.mod.level end
      return a.id < b.id
    end)
    return list
  end
  local function pickOf(group, modType, below)
    local list = ordered(group, modType)
    return list[math.min((below or tier.below) + 1, #list)]
  end
  -- how good a mod is among its kind: tier 1 is the highest mod level of the group and type that the base can spawn (whatever
  -- the character level allows), `tiers` how many there are, and the mod's own level is the item level it exists from
  local function tierOf(id)
    local mod = probe.affixes[id]
    if not mod then return nil end
    local tier, tiers = 1, 0
    for _, candidate in ipairs(modsByGroup(probe.affixes)[mod.group] or {}) do
      if candidate.mod.type == mod.type and probe:GetModSpawnWeight(candidate.mod) > 0 then
        tiers = tiers + 1
        if candidate.mod.level > mod.level then tier = tier + 1 end
      end
    end
    return tier, math.max(tiers, tier), mod.level
  end
  local resist, templ, used, suffixes = {}, {}, {}, 0
  for _, group in ipairs(resistGroups or {}) do
    local pick = suffixes < limits.Suffix and pickOf(group, "Suffix")
    if pick then
      suffixes = suffixes + 1
      used[group] = true
      resist[#resist + 1] = { id = pick.id, kind = "Suffix", group = group, why = "resistance" }
    end
  end
  for _, affix in ipairs(template and template.affixes or {}) do
    local mod = probe.affixes[affix.id]
    if mod and not used[mod.group] then
      local pick = pickOf(mod.group, mod.type)
      if pick then
        used[mod.group] = true
        templ[#templ + 1] = { id = pick.id, kind = mod.type, group = mod.group, why = "template" }
      end
    end
  end
  local groups = {}
  for group in pairs(modsByGroup(probe.affixes)) do groups[#groups + 1] = group end
  table.sort(groups)
  return { slotName = slotName, baseName = baseName, tier = tier, limits = limits, resist = resist, templ = templ, groups = groups,
    pickOf = pickOf, tierOf = tierOf, affixOf = function(id) return probe.affixes[id] end, untemplated = template == nil and base.type or nil }
end

-- The item of a slot with exactly these entries (as rareParts makes them), in this order, rolled as the tier says; the base's
-- implicit as the loader of PoB2's own rare list adds it. `socketed` ({count, runes = {rune names}}, optional) gives the item
-- that many rune sockets with those runes in the first of them, as the item text of PoB2 says it ("Sockets:" and "Rune:" lines,
-- which PoB2's own parser turns into the rune's mod lines).
local function assembleRare(slotName, baseName, picks, range, socketed)
  local head = "Gear " .. slotName .. "\n" .. baseText(baseName) .. "\nCrafted: true\n"
  if socketed and socketed.count > 0 then
    local sockets = {}
    for i = 1, socketed.count do sockets[i] = "S" end
    head = head .. "Sockets: " .. table.concat(sockets, " ") .. "\n"
    for _, rune in ipairs(socketed.runes or {}) do head = head .. "Rune: " .. rune .. "\n" end
  end
  local lines = {}
  for i, pick in ipairs(picks) do lines[i] = pick.kind .. ": {range:" .. range .. "}" .. pick.id end
  local item = new("Item"):Item(head .. table.concat(lines, "\n") .. (#lines > 0 and "\n" or ""), "RARE", true)
  if not item.base or item.base ~= data.itemBases[baseName] then error("PoB2 did not accept the item base " .. baseLabel(baseName), 0) end
  if item.base.implicit and #item.implicitModLines == 0 then
    local index = 1
    for line in item.base.implicit:gmatch("[^\n]+") do
      table.insert(item.implicitModLines, { line = line, modTags = item.base.implicitModTypes and item.base.implicitModTypes[index] or {} })
      index = index + 1
    end
  end
  item:Craft()
  return item
end

-- The entries `picks` plus the template's groups in the template's order, as many as the places left allow and never a group
-- already on the piece (the places still free after a choice by measurement are filled this way).
local function fillFromTemplate(parts, picks)
  local out, counts, used = {}, { Prefix = 0, Suffix = 0 }, {}
  for i, pick in ipairs(picks) do
    out[i] = pick
    counts[pick.kind] = counts[pick.kind] + 1
    used[pick.group] = true
  end
  for _, entry in ipairs(parts.templ) do
    if counts[entry.kind] < parts.limits[entry.kind] and not used[entry.group] then
      counts[entry.kind] = counts[entry.kind] + 1
      used[entry.group] = true
      out[#out + 1] = entry
    end
  end
  return out
end

-- A rare item for a base at a character level: the resistance suffixes, then the template's groups (see rareParts). Returns
-- the item, the base type when no template matched (else nil), and the entries the item carries.
local function makeRare(slotName, baseName, level, skillTags, tier, resistGroups)
  local parts = rareParts(slotName, baseName, level, skillTags, tier, resistGroups)
  local picks = fillFromTemplate(parts, parts.resist)
  return assembleRare(slotName, baseName, picks, tier.range), parts.untemplated, picks, parts
end

-- The weapon types of the skill that exist as bases, from the skill's weaponTypes, minus "None"; or nil when the skill needs
-- no weapon of its own.
local function weaponChoice(effect, level, oneHandedOnly)
  local wanted = {}
  for name in pairs(effect.weaponTypes or {}) do
    local info = data.weaponTypeInfo[name]
    if name ~= "None" and not (oneHandedOnly and not (info and info.oneHand)) then wanted[#wanted + 1] = name end
  end
  table.sort(wanted)
  local best
  for _, typeName in ipairs(wanted) do
    local twoHanded = data.weaponTypeInfo[typeName] and not data.weaponTypeInfo[typeName].oneHand
    -- "Staff" bases are both quarterstaves (sub type Warstaff) and caster staves; the skills mean the quarterstaff
    local baseName, req = bestBase(typeName, level, typeName == "Staff" and "Warstaff" or nil, true)
    if baseName and (not best or (twoHanded and not best.twoHanded) or (twoHanded == best.twoHanded and req > best.req)) then
      best = { baseName = baseName, req = req, twoHanded = twoHanded, typeName = typeName,
        subType = typeName == "Staff" and "Warstaff" or nil }
    end
  end
  return best
end

-- Whether PoB2 disables the skill unless both hands hold a weapon it can use (SkillType.DualWieldOnly, first in 1.0: Gladiator's
-- Prowess, two swords). The planner then makes two one-handed weapons of the skill's own type; a skill without a one-handed
-- type among its weapons has no such pair.
local function dualWieldOnly(effect)
  return effect.skillTypes and effect.skillTypes[SkillType.DualWieldOnly] and true or false
end

local WEAPONLESS_ATTACK_WEAPON = "Two Hand Mace"
-- Whether the skill's damage is an attack its gem grants beside it, without weapon types (Infernal Cry's explosion in 1.0):
-- the skill names no weapon, but the attack scales the weapon in hand, so the planner gives it a melee weapon, not a wand and a
-- focus (PoB2 counts a wand as no weapon for an attack). Only Strength gems: a mace is a Strength weapon. Skills that are
-- attacks themselves keep the wand and focus.
local function weaponlessAttack(effect)
  if next(effect.weaponTypes or {}) ~= nil then return false end
  local function isAttack(e) return e and e.skillTypes and e.skillTypes[SkillType.Attack] and next(e.weaponTypes or {}) == nil end
  for _, gem in pairs(data.gems) do
    if gem.grantedEffectId == effect.id and gem.tags and gem.tags.strength then
      for i = 1, 9 do
        local id = gem["additionalGrantedEffectId" .. i]
        if not id then break end
        if isAttack(data.skills[id]) then return true end
      end
    end
  end
  return false
end

-- Whether PoB2 disables the skill without a shield: the skill type, or a stat set flagged shieldAttack.
local function requiresShield(effect)
  if effect.skillTypes and effect.skillTypes[SkillType.RequiresShield] then return true end
  for _, set in ipairs(effect.statSets or {}) do
    if set.baseFlags and set.baseFlags.shieldAttack then return true end
  end
  return false
end

-- The gain of `value` over `base` as a ratio minus one; a base of nothing gives 1 for a value above nothing, else 0.
local function gainOf(value, base)
  if base > 0 then return value / base - 1 end
  return value > 0 and 1 or 0
end

-- The damage figure and the total effective hit points of what the misc calculator says for the build with `item` in the slot.
local function measureItem(calcFunc, slotName, item)
  local o = calcFunc({ repSlotName = slotName, repItem = item }, false)
  return report.figure(o), tonumber(o.TotalEHP) or 0
end

local function copyList(list)
  local out = {}
  for i, v in ipairs(list) do out[i] = v end
  return out
end

-- The text of one entry: the lines of PoB2's item text for the mod at the tier's roll, joined by "; ".
local function entryText(slotName, baseName, entry, range)
  local texts = {}
  for _, line in ipairs(assembleRare(slotName, baseName, { entry }, range).explicitModLines) do texts[#texts + 1] = line.line end
  return table.concat(texts, "; ")
end

-- Chooses the mods of one piece by measurement (rule in docs/plan/M6-regelpaket.md, "Regel der Auswahl"): every group the base
-- can carry, at its highest tier the level allows, is put on the piece with only its resistance suffixes and calculated; the
-- free prefix and suffix places are then filled in turns, the best group for the damage figure, the best for the total
-- effective hit points, and so on, starting with damage. Only a group that gains at least GEAR_PICK_MIN counts; an empty
-- list, or a best group whose place is full, gives way to the next of its list, and a list with nothing left to the other.
-- Ties: the lowest mod id. A group is used once. The places still free are filled from the template. Returns the entries of
-- the piece in the order of the choice.
local function chooseGear(calcFunc, parts, choose)
  local slotName, baseName, range = parts.slotName, parts.baseName, parts.tier.range
  local free = { Prefix = parts.limits.Prefix, Suffix = parts.limits.Suffix }
  local used = {}
  for _, entry in ipairs(parts.resist) do
    free[entry.kind] = free[entry.kind] - 1
    used[entry.group] = true
  end
  local damageList, defenceList, measured = {}, {}, {}
  if free.Prefix > 0 or free.Suffix > 0 then
    local figure0, ehp0 = measureItem(calcFunc, slotName, assembleRare(slotName, baseName, parts.resist, range, parts.socketed))
    for _, group in ipairs(parts.groups) do
      for _, kind in ipairs({ "Prefix", "Suffix" }) do
        local pick = not used[group] and free[kind] > 0 and parts.pickOf(group, kind, parts.tier.belowPicked)
        if pick then
          local picks = copyList(parts.resist)
          local entry = { id = pick.id, kind = kind, group = group }
          picks[#picks + 1] = entry
          local figure, ehp = measureItem(calcFunc, slotName, assembleRare(slotName, baseName, picks, range, parts.socketed))
          entry.damage, entry.ehp = gainOf(figure, figure0), gainOf(ehp, ehp0)
          measured[#measured + 1] = entry
          if entry.damage >= GEAR_PICK_MIN then damageList[#damageList + 1] = entry end
          if entry.ehp >= GEAR_PICK_MIN then defenceList[#defenceList + 1] = entry end
        end
      end
    end
  end
  table.sort(damageList, function(a, b) if a.damage ~= b.damage then return a.damage > b.damage end return a.id < b.id end)
  table.sort(defenceList, function(a, b) if a.ehp ~= b.ehp then return a.ehp > b.ehp end return a.id < b.id end)
  local lists = { damage = damageList, defence = defenceList }
  local other = { damage = "defence", defence = "damage" }
  -- the best entry of a list whose group is not used and whose place is free
  local function take(name)
    for _, entry in ipairs(lists[name]) do
      if not used[entry.group] and free[entry.kind] > 0 then return entry end
    end
  end
  local picks = copyList(parts.resist)
  local turn, chosen = "damage", 0
  while choose and chosen < (parts.tier.picks or 0) and (free.Prefix > 0 or free.Suffix > 0) do
    local name = turn
    local entry = take(name)
    if not entry then
      name = other[turn]
      entry = take(name)
    end
    if not entry then break end
    free[entry.kind] = free[entry.kind] - 1
    used[entry.group] = true
    chosen = chosen + 1
    picks[#picks + 1] = { id = entry.id, kind = entry.kind, group = entry.group, why = name }
    turn = other[name]
  end
  -- the ranking of the groups measured alone (the same whatever the tier's `picks`): those that gain at least GEAR_PICK_MIN in
  -- damage or in hit points, by damage gain, then hit points gain, then id; at most GEAR_RANKING_MAX
  local ranking = {}
  for _, entry in ipairs(measured) do
    if entry.damage >= GEAR_PICK_MIN or entry.ehp >= GEAR_PICK_MIN then ranking[#ranking + 1] = entry end
  end
  table.sort(ranking, function(a, b)
    if a.damage ~= b.damage then return a.damage > b.damage end
    if a.ehp ~= b.ehp then return a.ehp > b.ehp end
    return a.id < b.id
  end)
  for i = #ranking, GEAR_RANKING_MAX + 1, -1 do ranking[i] = nil end
  return fillFromTemplate(parts, picks), ranking
end

-- How many bases of a weapon type are measured against each other: the ones with the highest level requirement.
local WEAPON_CANDIDATES = 3

-- The base for a weapon slot by measurement: of the bases of `typeName` the character can carry, the WEAPON_CANDIDATES with the
-- highest level requirement are each made as the tier's rare (resistance suffixes, then the mods chosen by measurement as for
-- every piece), put in the slot of the build as it stands, and calculated; the best damage figure wins, ties go to the higher
-- level requirement, then the name (the order of bestBases, a later base must beat the best by more than nothing). A build
-- that has no damage figure yet, or a type with one base, gives the first of the list: the highest requirement.
local function measuredWeaponBase(slotName, typeName, subType, level, skillTags, tier)
  local list = bestBases(typeName, level, subType, true, WEAPON_CANDIDATES)
  if #list <= 1 then return list[1] and list[1].name end
  recalculate()
  local best, bestFigure
  withCalcsView(function()
    local calcFunc = calculator()
    for _, candidate in ipairs(list) do
      local parts = rareParts(slotName, candidate.name, level, skillTags, tier, nil)
      local picks = chooseGear(calcFunc, parts, true)
      local figure = measureItem(calcFunc, slotName, assembleRare(slotName, candidate.name, picks, tier.range))
      if not best or figure > bestFigure then best, bestFigure = candidate.name, figure end
    end
  end)
  return best
end

-- What `equipGear` records on every item it makes (`plannerPlan`): the entries with the text of each mod and its worth, and the
-- worth of the whole piece. The worth of a mod is the gain of the piece over the same piece without that mod, the worth of the
-- piece its gain over the base without any mod, both as a ratio minus one of the damage figure (`damage`) and of the total
-- effective hit points (`ehp`), measured in the build as it stands (the misc calculator, the pieces after this one as chosen).
local function planPiece(calcFunc, piece, figure, ehp)
  local parts, picks, range = piece.parts, piece.picks, piece.parts.tier.range
  local mods = {}
  for i, pick in ipairs(picks) do
    local rest = {}
    for j, other in ipairs(picks) do if j ~= i then rest[#rest + 1] = other end end
    local f, e = measureItem(calcFunc, piece.slot, assembleRare(piece.slot, piece.base, rest, range, parts.socketed))
    local tier, tiers, itemLevel = parts.tierOf(pick.id)
    mods[i] = { id = pick.id, text = entryText(piece.slot, piece.base, pick, range), kind = pick.kind:lower(), why = pick.why,
      damage = gainOf(figure, f), ehp = gainOf(ehp, e), tier = tier, tiers = tiers, itemLevel = itemLevel }
  end
  local f, e = measureItem(calcFunc, piece.slot, assembleRare(piece.slot, piece.base, {}, range, parts.socketed))
  local ranking = {}
  for i, entry in ipairs(piece.ranking or {}) do
    ranking[i] = { id = entry.id, text = entryText(piece.slot, piece.base, entry, range), kind = entry.kind:lower(), damage = entry.damage, ehp = entry.ehp }
  end
  local req = piece.item.requirements or {}
  piece.item.plannerPlan = { mods = mods, ranking = ranking, damage = gainOf(figure, f), ehp = gainOf(ehp, e),
    requires = { level = req.level, str = req.str, dex = req.dex, int = req.int } }
end

-- The three elemental resistances as the last calculation has them (with the penalty), in the order of RESISTANCE_ELEMENTS: per
-- element {element, total, cap}. PoB2 keeps no output for the cap itself: the resistance it counts (capped) plus what is missing
-- to the cap is the cap. gearCheckJson and fillRunes both read them here.
local RESISTANCE_ELEMENTS = { "Fire", "Cold", "Lightning" }
local function resistanceState(o)
  o = o or build.calcsTab.mainOutput
  local out = {}
  for i, element in ipairs(RESISTANCE_ELEMENTS) do
    out[i] = { element = element, total = tonumber(o[element .. "ResistTotal"]) or 0,
      cap = (tonumber(o[element .. "Resist"]) or 0) + (tonumber(o["Missing" .. element .. "Resist"]) or 0) }
  end
  return out
end

-- The resistance runes PoB2 knows for armour, per element (in the order of RESISTANCE_ELEMENTS) from its rune data at run time:
-- every rune whose armour entry is of type "Rune" and has exactly one mod line "+N% to <element> Resistance". Each list is sorted
-- by level requirement, then N, then name; an entry is {name, n, levelReq, text}.
local function resistanceRunes()
  local lists = {}
  for i = 1, #RESISTANCE_ELEMENTS do lists[i] = {} end
  for name, entry in pairs(data.itemMods.Runes) do
    local armour = entry.armour
    if armour and armour.type == "Rune" and #armour == 1 then
      local n, element = armour[1]:match("^%+(%d+)%% to (%a+) Resistance$")
      for i, wanted in ipairs(RESISTANCE_ELEMENTS) do
        if element == wanted then
          local list = lists[i]
          list[#list + 1] = { name = name, n = tonumber(n), levelReq = armour.levelReq or 0, text = armour[1] }
        end
      end
    end
  end
  for _, list in ipairs(lists) do
    table.sort(list, function(a, b)
      if a.levelReq ~= b.levelReq then return a.levelReq < b.levelReq end
      if a.n ~= b.n then return a.n < b.n end
      return a.name < b.name
    end)
  end
  return lists
end

-- The runes of the armour sockets of the equipped pieces, once, as the tier says (rule 4 of the plan): the pieces `pieces` (in
-- the order helmet, body armour, gloves, boots; each {sockets = n}) get `runes`, a list of rune names, from the build as it
-- stands (calculated, with every piece carrying the template's mods). Per element the rune is the one `tier.runeBelow` places
-- below the best the character level allows (the lowest when there is none below; an element with no rune the level allows gets
-- none). Going through the sockets in order, each takes the rune of the element furthest below its cap (ties: fire, cold,
-- lightning), the rune's N added to a running total without calculating; when no element is below its cap this socket and every
-- later one stays empty.
local function fillRunes(pieces, level, tier)
  local lists = resistanceRunes()
  local rune = {}
  for i, list in ipairs(lists) do
    local best = 0
    for j, entry in ipairs(list) do
      if entry.levelReq <= level then best = j end
    end
    rune[i] = best > 0 and list[math.max(1, best - (tier.runeBelow or 0))] or nil
  end
  local state = resistanceState()
  for _, piece in ipairs(pieces) do
    piece.runes = {}
    for _ = 1, piece.sockets do
      local pick, largest = nil, 0
      for i, entry in ipairs(state) do
        local missing = entry.cap - entry.total
        if rune[i] and missing > largest then pick, largest = i, missing end
      end
      if not pick then return end
      piece.runes[#piece.runes + 1] = rune[pick].name
      state[pick].total = state[pick].total + rune[pick].n
    end
  end
end

-- An upper bound of how far one swap of the cap suffix step can raise the total of an element (the total as PoB2 calculates it:
-- the BASE resistances times the INC and MORE of the element, truncated), or nil when none is certain. The swap adds one resistance
-- suffix of the element and takes away at most one suffix that is none of the three resistance groups; so the total rises by the
-- suffix's own value times the build's multiplier (adding a BASE changes no multiplier, taking a suffix away can only lower
-- them), plus one for the truncation. No bound when a suffix that could be replaced has any word about resistances (it could
-- lower the cap, which makes the check easier to pass). The value of the suffix is read from the item PoB2 makes with it.
-- Test switch: the global plannerCapSkipOff turns the skip off; plannerCapSkipCount counts the elements skipped.
local function capGainBound(stat, candidates)
  local env = build.calcsTab.mainEnv
  local modDB = env and env.player and env.player.modDB
  if not modDB then return nil end
  local multiplier = math.max(calcLib.mod(modDB, nil, stat, "ElementalResist"), 0)
  local best, valueOf = 0, {}
  for _, c in ipairs(candidates) do
    local p = c.piece
    if c.replaced then
      local affix = p.parts.affixOf(c.replaced.id)
      if not affix then return nil end
      for _, line in ipairs(affix) do
        if type(line) ~= "string" or line:lower():find("resist") then return nil end
      end
    end
    local new = c.picks[c.index]
    local key = p.slot .. "|" .. new.id
    if valueOf[key] == nil then
      local with = assembleRare(p.slot, p.base, { new }, p.parts.tier.range, p.parts.socketed)
      local without = assembleRare(p.slot, p.base, {}, p.parts.tier.range, p.parts.socketed)
      valueOf[key] = with.baseModList:Sum("BASE", nil, stat) - without.baseModList:Sum("BASE", nil, stat)
    end
    best = math.max(best, valueOf[key])
  end
  return best * multiplier + 1
end

-- The cap suffix step (after the choice by measurement, on the calculated build with every piece in its slot): the elements below
-- their cap, furthest below first (ties: fire, cold, lightning; the order is fixed once), are handled one after the other on the
-- build as it then stands. The candidates for an element are every pair of a piece of CAP_SUFFIX_ORDER that does not carry the
-- element's group and can carry it at the tier's `below`, and a suffix of the piece's picks that is none of the three resistance
-- groups (replaced by the resistance suffix), or a free suffix place (nothing replaced). Each is measured as the choice measures
-- (measureItem: the damage figure, then the total effective hit points, then the position in CAP_SUFFIX_ORDER, then the position
-- in the piece) and the best CAP_SUFFIX_TRIALS are tried in that order: applied for real and calculated in full, kept when the
-- element then stands at its cap and no element that stood at its cap before is below it now, else the piece is put back as it
-- was. `pieceList` entries are {slot, base, picks, parts}; `swap(piece, picks)` makes the piece again with the picks, puts it in
-- its slot and records it. Returns the list of what was kept: {slot, element, replaced = the entry that went or nil, trials}.
-- With `progressive` (measureWorn only, for a build that lost a whole piece's resistances) a swap is also kept when it raises
-- the element without reaching its cap, as long as no element that stood at its cap falls below it; the early skip is off then.
local function capSuffixes(pieceList, tier, swap, progressive)
  local first = resistanceState()
  local below = {}
  for i, entry in ipairs(first) do
    if entry.total < entry.cap then below[#below + 1] = { index = i, missing = entry.cap - entry.total } end
  end
  table.sort(below, function(a, b)
    if a.missing ~= b.missing then return a.missing > b.missing end
    return a.index < b.index
  end)
  local isResistance = {}
  for _, group in ipairs(RESISTANCE_GROUPS) do isResistance[group] = true end
  local bySlot = {}
  for _, piece in ipairs(pieceList) do bySlot[piece.slot] = piece end
  local kept = {}
  for _, element in ipairs(below) do
    local before = resistanceState()
    if before[element.index].total < before[element.index].cap then
      local group = RESISTANCE_GROUPS[element.index]
      local candidates = {}
      for position, slotName in ipairs(CAP_SUFFIX_ORDER) do
        local piece = bySlot[slotName]
        local carries = false
        if piece then for _, pick in ipairs(piece.picks) do if pick.group == group then carries = true end end end
        local entry = piece and not carries and piece.parts.pickOf(group, "Suffix")
        if entry then
          local new = { id = entry.id, kind = "Suffix", group = group, why = "resistance" }
          local suffixes = 0
          for _, pick in ipairs(piece.picks) do if pick.kind == "Suffix" then suffixes = suffixes + 1 end end
          if suffixes < piece.parts.limits.Suffix then
            local picks = copyList(piece.picks)
            picks[#picks + 1] = new
            candidates[#candidates + 1] = { piece = piece, picks = picks, position = position, index = #picks }
          end
          for j, pick in ipairs(piece.picks) do
            if pick.kind == "Suffix" and not isResistance[pick.group] then
              local picks = copyList(piece.picks)
              picks[j] = new
              candidates[#candidates + 1] = { piece = piece, picks = picks, position = position, index = j, replaced = pick }
            end
          end
        end
      end
      -- no candidate can bring the element to its cap: nothing to measure and nothing to try (the result is the same)
      if #candidates > 0 and not progressive and not rawget(_G, "plannerCapSkipOff") then
        local bound = capGainBound(RESISTANCE_ELEMENTS[element.index] .. "Resist", candidates)
        if bound and before[element.index].total + bound <= before[element.index].cap then
          candidates = {}
          _G.plannerCapSkipCount = (rawget(_G, "plannerCapSkipCount") or 0) + 1
        end
      end
      if #candidates > 0 then withCalcsView(function()
        local calcFunc = calculator()
        for _, c in ipairs(candidates) do
          local p = c.piece
          c.figure, c.ehp = measureItem(calcFunc, p.slot, assembleRare(p.slot, p.base, c.picks, p.parts.tier.range, p.parts.socketed))
        end
      end) end
      table.sort(candidates, function(a, b)
        if a.figure ~= b.figure then return a.figure > b.figure end
        if a.ehp ~= b.ehp then return a.ehp > b.ehp end
        if a.position ~= b.position then return a.position < b.position end
        return a.index < b.index
      end)
      for trial = 1, math.min(CAP_SUFFIX_TRIALS, #candidates) do
        local c = candidates[trial]
        local old = c.piece.picks
        swap(c.piece, c.picks)
        recalculate()
        local now = resistanceState()
        local ok = now[element.index].total >= now[element.index].cap
          or (progressive and now[element.index].total > before[element.index].total)
        for i, entry in ipairs(before) do
          if entry.total >= entry.cap and now[i].total < now[i].cap then ok = false end
        end
        if ok then
          kept[#kept + 1] = { slot = c.piece.slot, element = RESISTANCE_ELEMENTS[element.index], replaced = c.replaced, trials = trial }
          break
        end
        swap(c.piece, old)
        recalculate()
      end
    end
  end
  return kept
end

-- Equips typical gear and returns the list of what was put where, plus the base types that had no template. The four armour
-- pieces carry rune sockets as the tier says and resistance runes in them, up to the caps (fillRunes, once, after all pieces
-- carry the template's mods and before the choice by measurement); after the choice, for each element still below its cap, one
-- suffix of a piece is swapped for that element's resistance suffix (or a free place takes it), the swap chosen by measurement and
-- kept only when the calculation puts the element at its cap (capSuffixes). Unless
-- `handsOnly`, the mods of the pieces are then chosen by measurement (chooseGear) on the damage figure of the build as it stands,
-- one piece after the other in GEAR_PIECE_ORDER, each calculated while the pieces before it are chosen and the ones after it
-- carry the template's mods; a build without a damage figure keeps the template. The items carry `plannerPlan` (planPiece).
local function equipGear(level, effect, skillTags, attribute, handsOnly, tier, worn)
  tier = tier or GEAR_TIERS.typical
  local items, untemplated, pieceList = {}, {}, {}
  -- The unique items to wear (U.parse): each takes its slot before the other pieces are made, so the choice by measurement and
  -- the cap step work around it, and neither changes it. A piece that is not worn (character below its level requirement) or a
  -- frame made for the fit that follows (`handsOnly`) leaves the slot to the planner's rare. An entry with `existing` is an item
  -- the build already wears (setGearTier); it stays as it is.
  local wearing = {}
  for _, entry in ipairs(handsOnly and {} or worn or {}) do
    if entry.wear then wearing[entry.slot] = entry end
  end
  local function wearAt(slotName)
    local entry = wearing[slotName]
    if not entry then return false end
    local item = entry.existing or U.put(slotName, entry.item)
    item.plannerSlot = slotName
    items[#items + 1] = item
    return true
  end
  -- the elements go round (fire, cold, lightning) without a break over the armour and jewellery pieces in the order they are
  -- equipped; the last pieces carry one more than `tier.resists` so that the total is a multiple of three and the three
  -- elements come out even (never above the tier's suffix limit)
  local round, pieceIndex, pieceCount, extra = 0, 0, 0, 0
  local function nextResists()
    local groups = {}
    pieceIndex = pieceIndex + 1
    local count = tier.resists or 0
    if pieceIndex > pieceCount - extra and count + 1 <= tier.suffixes then count = count + 1 end
    for _ = 1, count do
      groups[#groups + 1] = RESISTANCE_GROUPS[round % #RESISTANCE_GROUPS + 1]
      round = round + 1
    end
    return groups
  end
  local function equip(slotName, baseName, resistGroups)
    local item, missing, picks, parts = makeRare(slotName, baseName, level, skillTags, tier, resistGroups)
    build.itemsTab:AddItem(item, true)
    build.itemsTab.slots[slotName]:SetSelItemId(item.id)
    item.plannerSlot = slotName
    items[#items + 1] = item
    pieceList[#pieceList + 1] = { slot = slotName, base = baseName, item = item, picks = picks, parts = parts }
    if missing then untemplated[#untemplated + 1] = missing end
    return item
  end
  -- puts a made item in the place of a piece's item (the old one is deleted) and records it
  local function replacePiece(piece, item, picks)
    local old = piece.item
    build.itemsTab:AddItem(item, true)
    build.itemsTab.slots[piece.slot]:SetSelItemId(item.id)
    build.itemsTab:DeleteItem(old, true)
    item.plannerSlot = piece.slot
    for i, kept in ipairs(items) do if kept == old then items[i] = item end end
    piece.item, piece.picks = item, picks
  end
  local armourType = ARMOUR_BY_ATTRIBUTE[attribute]
  local weapon = weaponChoice(effect, level)
  -- The weapon base: by measurement, except with `handsOnly` (the question there is only whether the skill gives a figure at
  -- all, asked once per skill of the game, and three made and calculated candidates per skill cost five times the scan).
  local function weaponBase(typeName, subType)
    if handsOnly then return (bestBase(typeName, level, subType, true)) end
    return (measuredWeaponBase("Weapon 1", typeName, subType, level, skillTags, tier))
  end
  if requiresShield(effect) then
    -- A shield skill: a shield in the off hand, so a one-handed weapon in the main hand: the skill's own choice among one-handed
    -- types, or, when it names none, the best one-handed mace (a plain melee weapon).
    -- every shield base carries an implicit that grants the shield skill, so grants are allowed here
    if not wearAt("Weapon 2") then
      local shield = bestBase("Shield", level, armourType, true) or bestBase("Shield", level, nil, true)
      if shield then equip("Weapon 2", shield) end
    end
    if not wearAt("Weapon 1") then
      local hand = weaponChoice(effect, level, true)
      local handBase = hand and weaponBase(hand.typeName, hand.subType)
        or (next(effect.weaponTypes or {}) == nil and weaponBase("One Hand Mace", nil))
      if handBase then equip("Weapon 1", handBase) end
    end
  elseif dualWieldOnly(effect) and weaponChoice(effect, level, true) then
    -- two one-handed weapons of the skill's type: the measured base in the main hand, the same base in the off hand
    local hand = weaponChoice(effect, level, true)
    local first
    if not wearAt("Weapon 1") then
      first = weaponBase(hand.typeName, hand.subType)
      if first then equip("Weapon 1", first) end
    end
    if not wearAt("Weapon 2") then
      local second = first or bestBase(hand.typeName, level, hand.subType, true)
      if second then equip("Weapon 2", second) end
    end
  elseif weapon then
    if not wearAt("Weapon 1") then equip("Weapon 1", weaponBase(weapon.typeName, weapon.subType)) end
  elseif weaponlessAttack(effect) then
    if not wearAt("Weapon 1") then
      local mace = weaponBase(WEAPONLESS_ATTACK_WEAPON, nil)
      if mace then equip("Weapon 1", mace) end
    end
  elseif next(effect.weaponTypes or {}) == nil then
    -- a spell or another skill without a weapon restriction: a wand and a focus
    if not wearAt("Weapon 1") then
      local wand = weaponBase("Wand", nil)
      if wand then equip("Weapon 1", wand) end
    end
    if not wearAt("Weapon 2") then
      local focus = bestBase("Focus", level)
      if focus then equip("Weapon 2", focus) end
    end
  end
  if handsOnly then return items, untemplated end
  -- the unique armour and jewellery, before any other piece is made
  for _, slotName in ipairs(U.WEARABLE_FIXED) do wearAt(slotName) end
  local pieces = {}
  for _, slot in ipairs(ARMOUR_SLOTS) do
    local baseName = not wearing[slot[1]] and bestBase(slot[2], level, armourType)
    if baseName then pieces[#pieces + 1] = { slot[1], baseName } end
  end
  for _, slot in ipairs(JEWELLERY_SLOTS) do
    local baseName = not wearing[slot[1]] and bestBase(slot[2], level)
    if baseName then pieces[#pieces + 1] = { slot[1], baseName } end
  end
  pieceCount = #pieces
  local total = pieceCount * (tier.resists or 0)
  extra = (#RESISTANCE_GROUPS - total % #RESISTANCE_GROUPS) % #RESISTANCE_GROUPS
  for _, piece in ipairs(pieces) do equip(piece[1], piece[2], nextResists()) end

  -- the runes of the armour sockets, once, on the build as it stands: the four pieces get their sockets (as many as the tier
  -- says, never more than the base has), the runes fill them up to the resistance caps (fillRunes), and each piece is made again
  -- with its sockets and runes. They stay as they are from here on: every item made for the piece carries them (`parts.socketed`).
  recalculate()
  local armourPieces = {}
  for _, slot in ipairs(ARMOUR_SLOTS) do
    for _, piece in ipairs(pieceList) do
      if piece.slot == slot[1] then
        local wanted = slot[1] == "Body Armour" and tier.socketsBody or tier.sockets
        piece.sockets = math.min(wanted or 0, data.itemBases[piece.base].socketLimit or 0)
        armourPieces[#armourPieces + 1] = piece
      end
    end
  end
  fillRunes(armourPieces, level, tier)
  for _, piece in ipairs(armourPieces) do
    if piece.sockets > 0 then
      piece.parts.socketed = { count = piece.sockets, runes = piece.runes }
      replacePiece(piece, assembleRare(piece.slot, piece.base, piece.picks, tier.range, piece.parts.socketed), piece.picks)
    end
  end
  recalculate()

  -- the choice by measurement: the pieces in the fixed order, each on the build as it stands
  local main = build.calcsTab.mainOutput
  local ordered = {}
  for _, name in ipairs(GEAR_PIECE_ORDER) do
    for _, piece in ipairs(pieceList) do if piece.slot == name then ordered[#ordered + 1] = piece end end
  end
  local choose = report.figure(main) > 0
  for pieceNo, piece in ipairs(ordered) do
    plannerStep("gear", pieceNo - 1, #ordered)
    local picks, ranking = withCalcsView(function() return chooseGear(calculator(), piece.parts, choose) end)
    piece.ranking = ranking
    local same = #picks == #piece.picks
    for i = 1, same and #picks or 0 do
      if picks[i].id ~= piece.picks[i].id then same = false end
    end
    if not same then
      replacePiece(piece, assembleRare(piece.slot, piece.base, picks, tier.range, piece.parts.socketed), picks)
      recalculate()
    end
  end
  plannerStep("gear", #ordered, #ordered)
  -- the cap suffix step, on the pieces as they are now (capSuffixes); the plan below sees the final picks
  recalculate()
  capSuffixes(pieceList, tier, function(piece, picks)
    replacePiece(piece, assembleRare(piece.slot, piece.base, picks, tier.range, piece.parts.socketed), picks)
  end)
  -- what each piece and each mod is worth, on the build with all pieces chosen
  local figure, ehp = report.figure(build.calcsTab.mainOutput), tonumber(build.calcsTab.mainOutput.TotalEHP) or 0
  withCalcsView(function()
    local calcFunc = calculator()
    for _, piece in ipairs(ordered) do
      planPiece(calcFunc, piece, figure, ehp)
      -- what slotUpgrades needs to make the piece again at the next tier (never written to a build file)
      piece.item.plannerNext = { parts = piece.parts, picks = piece.picks, level = level, skillTags = skillTags }
    end
  end)
  return items, untemplated
end

-- Runs `body` with the main socket group holding only its skill gem (the support gems are put back, the same tables in the same
-- order, also after an error). The gear is chosen on the figure of the main skill alone, so that the same request gives the same
-- gear whether the build has support gems at that moment or not.
local function withoutSupports(group, body)
  local held = {}
  for i = #group.gemList, 2, -1 do
    held[#held + 1] = group.gemList[i]
    group.gemList[i] = nil
  end
  build.skillsTab:ProcessSocketGroup(group)
  local ok, a, b = pcall(body)
  for i = #held, 1, -1 do group.gemList[#group.gemList + 1] = held[i] end
  build.skillsTab:ProcessSocketGroup(group)
  if not ok then error(a, 0) end
  return a, b
end

-- The class's main attribute: the highest base attribute, a tie going to strength, then dexterity.
local function classAttribute(class)
  local best, attribute = 0, "str"
  for _, a in ipairs(ATTRIBUTE_ORDER) do
    local value = class["base_" .. a] or 0
    if value > best then best, attribute = value, a end
  end
  return attribute
end

-- Assumed support sockets of a typical character, by character level: {first level that does NOT get it, value}, the last
-- step open-ended. Ladder characters at level 100 hold up to five supports on their main skills.
local SUPPORT_SOCKET_STEPS = { { 30, 2 }, { 65, 3 }, { 85, 4 }, { math.huge, 5 } }

-- Assumed support gem tier a typical character has found, by character level: the highest `Tier` of a support gem offered.
local SUPPORT_TIER_STEPS = { { 14, 1 }, { 30, 2 }, { 45, 3 }, { 65, 4 }, { math.huge, 5 } }

-- The helper skills createBuild can choose for the main skill (`companions`): the roles that are candidates, at most
-- COMPANION_MAX in all, and the smallest gain of the damage figure (relative to the figure before the candidate) that a
-- helper skill must bring: a persistent buff costs no key press, every other helper skill costs one, so it must bring more.
-- At most one offering is chosen; curses and marks are limited by PoB2's own limits of the build (EnemyCurseLimit,
-- EnemyMarkLimit). An offering needs a minion to use up, so it is a candidate only when the main skill is a minion skill.
local COMPANION_ROLES = { "curse", "mark", "buff", "offering" }
local COMPANION_MAX = 4
local COMPANION_THRESHOLD = { buff = 0.02, curse = 0.05, mark = 0.05, offering = 0.05 }
local COMPANION_OFFERINGS = 1

local function stepValue(steps, level)
  for _, step in ipairs(steps) do
    if level < step[1] then return step[2] end
  end
  return steps[#steps][2]
end

local function supportSockets(level) return stepValue(SUPPORT_SOCKET_STEPS, level) end
local function supportTierCap(level) return stepValue(SUPPORT_TIER_STEPS, level) end

-- A gem instance for a socket group's list.
local function gemInstance(id, level)
  local gem = data.gems[id]
  return { gemId = id, nameSpec = gem.name, level = gemLevelFor(gem, gem.grantedEffect, level), quality = 0, enabled = true,
    count = 1, enableGlobal1 = true, enableGlobal2 = true, skillId = gem.grantedEffectId, gemData = gem }
end

-- Chooses up to `count` support gems for the main active skill of the group by calculation and puts them into the group.
-- Candidates: supports PoB2 lets support the skill, with a Tier from 1 up to `tierCap`, one per gem family. Each round
-- calculates every candidate with PoB2's misc calculator, the way the gem drop-down sorts by damage (GemSelectControl.lua
-- CalcOutputWithThisGem: the candidate is appended to the group's list for one call), and keeps the one with the highest
-- damage figure (ties: the lowest id); a round whose best does not raise the figure ends the choice. A skill with no damage
-- figure gets none. `excluded` (optional, a set of gem ids) names gems that are never candidates. Returns the gems chosen in
-- order, as {id, name, tier}. The group is left processed but not calculated.
local function chooseSupports(group, level, count, tierCap, excluded, reasons)
  local picked = {}
  local active = group.displaySkillList and group.displaySkillList[group.mainActiveSkill or 1]
  if count <= 0 or not active or report.figure(build.calcsTab.mainOutput) <= 0 then return picked end
  local candidates = {}
  for id, gem in pairs(data.gems) do
    local effect = gem.grantedEffect
    if effect and effect.support and (gem.Tier or 0) >= 1 and gem.Tier <= tierCap and not (excluded and excluded[id])
      and calcLib.canGrantedEffectSupportActiveSkill(effect, active) then
      candidates[#candidates + 1] = id
    end
  end
  table.sort(candidates)
  local calcFunc = calculator()
  local options = { nodeAlloc = true, requirementsItems = true, requirementsGems = true, skipEHP = true }
  local taken = {}
  local function figureWith(extra)
    local list = group.gemList
    local position
    if extra then
      position = #list + 1
      list[position] = gemInstance(extra, level)
    end
    local ok, out = pcall(calcFunc, nil, false, options)
    if position then list[position] = nil end
    if not ok then error(out, 0) end
    return report.figure(out)
  end
  withCalcsView(function()
    local best = figureWith(nil)
    for round = 1, count do
      plannerStep("supports", round - 1, count)
      local pick, pickFigure = nil, best
      for _, id in ipairs(candidates) do
        local effect = data.gems[id].grantedEffect
        local clash = taken[effect]
        for _, family in ipairs(effect.gemFamily or {}) do clash = clash or taken[family] end
        if not clash then
          local figure = figureWith(id)
          if figure > pickFigure then pick, pickFigure = id, figure end
        end
      end
      if not pick then break end
      local effect = data.gems[pick].grantedEffect
      taken[effect] = true
      for _, family in ipairs(effect.gemFamily or {}) do taken[family] = true end
      local instance = gemInstance(pick, level)
      group.gemList[#group.gemList + 1] = instance
      picked[#picked + 1] = { id = pick, name = data.gems[pick].name, tier = data.gems[pick].Tier, instance = instance }
      best = pickFigure
    end
    -- with `reasons`: what each chosen gem adds with the others in place (the same figure with it against without it); the
    -- instance is taken out of the list and put back as the same table in the same place, so the choice does not change
    if reasons then
      for _, support in ipairs(picked) do
        local list = group.gemList
        local position
        for i, entry in ipairs(list) do if entry == support.instance then position = i break end end
        if position then
          table.remove(list, position)
          local ok, without = pcall(figureWith, nil)
          table.insert(list, position, support.instance)
          if not ok then error(without, 0) end
          support.adds = gainOf(best, without)
        end
      end
    end
    plannerStep("supports", count, count)
  end)
  build.skillsTab:ProcessSocketGroup(group)
  return picked
end

-- The request field `companions` of createBuild and checkpoint: absent or false is none, true is "choose", an object
-- {exclude = [gem id, ...]} is "choose without these skills", with `use = [gem id, ...]` "place these, in this order, the ones
-- that can be used at the level (see chooseCompanions)"; anything else is an error, as is an unknown gem id or one that is
-- not an active skill (checked before the build is touched). Returns false (none) or {excluded = set, list = [{id, name}]}.
local function companionsRequest(value)
  if value == nil or value == false then return false end
  if value == true then return { excluded = {}, list = {} } end
  if type(value) ~= "table" or value[1] ~= nil then error("companions must be true, false or an object {exclude: [gem ids]}: " .. tostring(value), 0) end
  local out = { excluded = {}, list = {} }
  if value.use ~= nil then
    -- the helper skills of the finished build, in its order: placed where the level allows instead of chosen (chooseCompanions)
    if type(value.use) ~= "table" then error("companions.use must be a list of gem ids", 0) end
    out.use = {}
    for _, id in ipairs(value.use) do
      local _, effect = entryOfGem(id, "skill")
      if effect.support or not effect.levels then error("not an active skill gem: " .. tostring(id), 0) end
      out.use[#out.use + 1] = id
    end
  end
  if value.exclude ~= nil and type(value.exclude) ~= "table" then error("companions.exclude must be a list of gem ids", 0) end
  for _, id in ipairs(value.exclude or {}) do
    local gem, effect = entryOfGem(id, "skill")
    if effect.support or not effect.levels then error("not an active skill gem: " .. tostring(id), 0) end
    if not out.excluded[id] then
      out.excluded[id] = true
      out.list[#out.list + 1] = { id = id, name = gem.name }
    end
  end
  return out
end

-- The helper skills (groups createBuild put next to the main group), in the order they sit in the build.
local function companionGroups()
  local list = {}
  for i, group in ipairs(build.skillsTab.socketGroupList) do
    if isCompanionGroup(group, i) then list[#list + 1] = group end
  end
  return list
end

-- Takes the helper groups out of the build (the main group stays), and the trigger skill's group unless `keepTrigger`; the
-- caller recalculates.
local function removeCompanions(keepTrigger)
  local groups = build.skillsTab.socketGroupList
  for i = #groups, 1, -1 do
    if isCompanionGroup(groups[i], i) or (not keepTrigger and isTriggerGroup(groups[i], i)) then table.remove(groups, i) end
  end
  local main = groups[1]
  if main then
    main.plannerCompanionsRejected, main.plannerCompanionsExcluded, main.plannerCompanionsRefused = nil, nil, nil
    if not keepTrigger then main.plannerTriggerTried = nil end
  end
end

-- The highest gem level of a helper skill that the character level allows (gemLevelFor's rule) and whose attribute
-- requirements (PoB2's calcLib.getGemStatRequirement, as skillRules gives them) stay within `limits` ({str,dex,int}), or nil.
local function companionLevel(gem, effect, characterLevel, limits)
  local maxLevel = gem.naturalMaxLevel or math.huge
  local levels = {}
  local first = firstGemLevel(gem, effect)
  for level, row in pairs(effect.levels) do
    if type(level) == "number" and level >= first and level <= maxLevel and (row.levelRequirement or 0) <= characterLevel then levels[#levels + 1] = level end
  end
  table.sort(levels, function(a, b) return a > b end)
  for _, level in ipairs(levels) do
    local needed = effect.levels[level].levelRequirement or 0
    if calcLib.getGemStatRequirement(needed, gem.reqStr or 0, false) <= limits.str
      and calcLib.getGemStatRequirement(needed, gem.reqDex or 0, false) <= limits.dex
      and calcLib.getGemStatRequirement(needed, gem.reqInt or 0, false) <= limits.int then
      return level
    end
  end
  return nil
end

local function isMinionSkill(effect)
  if roleOf(effect) == "minion" then return true end
  for t in pairs(effect.skillTypes or {}) do
    local name = SkillTypeName[t]
    if name == "Minion" or name == "CreatesMinion" then return true end
  end
  return false
end

-- Chooses helper skills for the main skill of `mainGroup` by calculation and puts each into the build as its own enabled
-- socket group (no support gems) after the main group. The build must be calculated (a full calculation) and the Support Gems
-- chosen. The rounds, all on PoB2's full calculation:
--   1. Base: the damage figure of the build (none: no helper skills).
--   2. Candidates: the active skills of listSkills other than the main skill, with the role curse, mark, buff or offering, by
--      id; an offering only when the main skill is a minion skill. Gem level: companionLevel, with the attributes the build
--      has or already requires as the limit; no level fits: out.
--   3. A round puts each candidate in as a group, calculates, reads the figure, SpiritUnreserved, the Spirit it reserves and
--      whether PoB2 disabled it, and takes it out again. Not eligible: disabled, a Spirit balance below 0 that the skill makes
--      (it reserves Spirit), the role's limit reached, a gain below the role's threshold. The largest gain is kept
--      (ties: lowest id) and stays in the build. Later rounds only try the candidates whose first-round gain reached the
--      threshold. It ends after COMPANION_MAX helpers or when no candidate is eligible.
-- Marks each chosen group (`plannerCompanion`: id, name, role, gemLevel, spirit, gain) and the main group with the rejected
-- candidates (`plannerCompanionsRejected`: those that reached the threshold in round 1 but were not chosen), which
-- companionReply writes. Leaves the build calculated.
local function chooseCompanions(mainGroup, level, options)
  local groups = build.skillsTab.socketGroupList
  local mainGem = mainGroup.gemList[1]
  local mainId = mainGem and mainGem.gemId
  local mainEffect = mainGem and data.gems[mainId] and data.gems[mainId].grantedEffect
  local function numbers()
    local o = build.calcsTab.mainOutput
    -- the Spirit reserved is Spirit minus SpiritUnreserved, not SpiritReserved: PoB2 caps that one at the maximum
    return { figure = report.figure(o), unreserved = tonumber(o.SpiritUnreserved) or 0,
      reserved = (tonumber(o.Spirit) or 0) - (tonumber(o.SpiritUnreserved) or 0),
      curse = tonumber(o.EnemyCurseLimit) or 0, mark = tonumber(o.EnemyMarkLimit) or 0 }
  end
  local base = numbers()
  mainGroup.plannerCompanionsRejected, mainGroup.plannerCompanionsExcluded = {}, options.list
  if not mainEffect or base.figure <= 0 then return end
  local minionBuild = isMinionSkill(mainEffect)
  local wanted = {}
  for _, role in ipairs(COMPANION_ROLES) do wanted[role] = true end
  local candidates = {}
  for _, skill in ipairs(playerSkills()) do
    local role = roleOf(skill.effect)
    if skill.id ~= mainId and not options.excluded[skill.id] and wanted[role] and (role ~= "offering" or minionBuild) then
      candidates[#candidates + 1] = { id = skill.id, name = skill.name, gem = skill.gem, effect = skill.effect, role = role }
    end
  end
  table.sort(candidates, function(a, b) return a.id < b.id end)

  local function evaluate(candidate)
    local o = build.calcsTab.mainOutput
    local limits = { str = math.max(tonumber(o.Str) or 0, tonumber(o.ReqStr) or 0), dex = math.max(tonumber(o.Dex) or 0, tonumber(o.ReqDex) or 0),
      int = math.max(tonumber(o.Int) or 0, tonumber(o.ReqInt) or 0) }
    local gemLevel = companionLevel(candidate.gem, candidate.effect, level, limits)
    if not gemLevel then
      local any = companionLevel(candidate.gem, candidate.effect, level, { str = math.huge, dex = math.huge, int = math.huge })
      return nil, any and "attributes" or "level"
    end
    local instance = gemInstance(candidate.id, level)
    instance.level = gemLevel
    local group = { label = candidate.name, enabled = true, gemList = { instance } }
    groups[#groups + 1] = group
    build.skillsTab:ProcessSocketGroup(group)
    recalculate()
    local now = numbers()
    local reason
    for _, skill in ipairs(build.calcsTab.mainEnv.player.activeSkillList) do
      if skill.socketGroup == group then
        local flags = skill.skillFlags
        if skill.disableReason then reason = skill.disableReason
        elseif flags and flags.disable then reason = "disabled" end
      end
    end
    -- by identity: PoB2 itself adds and takes away groups of granted skills during a calculation
    for i = #groups, 1, -1 do if groups[i] == group then table.remove(groups, i) end end
    -- the main group is processed again, as PoB2 keeps parts of the removed skill in the calculation otherwise
    build.skillsTab:ProcessSocketGroup(mainGroup)
    return { figure = now.figure, unreserved = now.unreserved, spirit = now.reserved, gemLevel = gemLevel, disabled = reason, group = group }
  end

  if options.use then
    -- The helper skills of the finished build, placed in its order: each one that has a gem level at the character level, whose
    -- attributes the build has and that PoB2 does not disable or push the Spirit below 0 with, goes in; the others are noted
    -- with the reason (`plannerCompanionsRefused`: id, name, reason "level", "attributes", "spirit" or PoB2's own). No gain
    -- threshold and no limit per role: the choice was made once for the finished build.
    local refused = {}
    for _, id in ipairs(options.use) do
      local gem, effect = entryOfGem(id, "skill")
      if id ~= mainId and not options.excluded[id] then
        local candidate = { id = id, name = gem.name, gem = gem, effect = effect, role = roleOf(effect) }
        local before = numbers()
        local result, why = evaluate(candidate)
        local reserves = result and result.spirit - before.reserved or 0
        local reason = why
        if result and result.disabled then reason = result.disabled
        elseif result and result.unreserved < 0 and reserves > 0 then reason = "spirit" end
        if result and not reason then
          result.group.plannerCompanion = { id = id, name = gem.name, role = candidate.role, gemLevel = result.gemLevel,
            spirit = reserves > 0 and reserves or 0, gain = before.figure > 0 and (result.figure / before.figure - 1) or 0 }
          groups[#groups + 1] = result.group
          build.skillsTab:ProcessSocketGroup(result.group)
          recalculate()
        else
          refused[#refused + 1] = { id = id, name = gem.name, reason = reason }
        end
      end
    end
    mainGroup.plannerCompanionsRefused = refused
    recalculate()
    return
  end

  local chosen, count = {}, { curse = 0, mark = 0, offering = 0 }
  local pool, firstGain = {}, {}
  for i, candidate in ipairs(candidates) do pool[i] = candidate end
  local stopped = nil
  for round = 1, COMPANION_MAX do
    local before = numbers()
    local best, bestGain, bestResult
    local survivors = {}
    for poolNo, candidate in ipairs(pool) do
      plannerStep("helpers", poolNo - 1, #pool)
      local limit = (candidate.role == "curse" and before.curse) or (candidate.role == "mark" and before.mark)
        or (candidate.role == "offering" and COMPANION_OFFERINGS) or nil
      if limit and count[candidate.role] >= limit then
        candidate.reason = "limit"
        survivors[#survivors + 1] = candidate
      else
        local result, why = evaluate(candidate)
        local gain = result and before.figure > 0 and (result.figure / before.figure - 1) or 0
        if round == 1 then firstGain[candidate.id] = gain end
        candidate.lastGain = gain
        local eligible = result ~= nil and not result.disabled
        if not result then candidate.reason = why elseif result.disabled then candidate.reason = result.disabled end
        if eligible and gain >= COMPANION_THRESHOLD[candidate.role] then
          survivors[#survivors + 1] = candidate
          -- a skill that reserves Spirit may not push the balance below 0 (PoB2 itself does not refuse it)
          local reserves = result.spirit - before.reserved
          if result.unreserved < 0 and reserves > 0 then
            candidate.reason = "spirit"
          else
            candidate.reason = nil
            if not best or gain > bestGain then best, bestGain, bestResult = candidate, gain, result end
          end
        elseif eligible then
          candidate.reason = "gain"
        end
      end
    end
    plannerStep("helpers", #pool, #pool)
    pool = survivors
    if not best then break end
    local result = bestResult
    local reserves = result.spirit - before.reserved
    result.group.plannerCompanion = { id = best.id, name = best.name, role = best.role, gemLevel = result.gemLevel,
      spirit = reserves > 0 and reserves or 0, gain = bestGain }
    groups[#groups + 1] = result.group
    build.skillsTab:ProcessSocketGroup(result.group)
    recalculate()
    chosen[#chosen + 1] = best
    count[best.role] = (count[best.role] or 0) + 1
    local rest = {}
    for _, candidate in ipairs(pool) do if candidate ~= best then rest[#rest + 1] = candidate end end
    pool = rest
    if round == COMPANION_MAX then stopped = "count" end
  end
  local rejected = {}
  for _, candidate in ipairs(candidates) do
    local gain = firstGain[candidate.id]
    local taken = false
    for _, c in ipairs(chosen) do if c == candidate then taken = true end end
    if not taken and gain and gain >= COMPANION_THRESHOLD[candidate.role] then
      local reason = candidate.reason or stopped or "gain"
      -- the gain of the last round in which it was calculated, against the figure before that round
      rejected[#rejected + 1] = { id = candidate.id, name = candidate.name, role = candidate.role, gain = candidate.lastGain or gain, reason = reason }
    end
  end
  table.sort(rejected, function(a, b)
    if a.gain ~= b.gain then return a.gain > b.gain end
    return a.id < b.id
  end)
  mainGroup.plannerCompanionsRejected = rejected
  recalculate()
end

-- The request fields `needs` and `needsExcluded` of createBuild and checkpoint (the app reads them from the skill's fact): `needs`
-- is {types = [PoB2 skill type names], verb}, the types the skill that triggers the main skill must all carry; `needsExcluded`
-- is a list of gem ids that are never chosen (the skills that have a fact of their own); `needsSupportsExcluded` is a list of Support
-- Gem names that are never a Support Gem of the trigger skill (a name PoB2 does not know is ignored). Absent `needs`: nil, and the step does not
-- run. Anything malformed is an error, before the build is touched.
local function needsRequest(req)
  local needs = req.needs
  if needs == nil then return nil end
  if type(needs) ~= "table" or type(needs.types) ~= "table" or #needs.types == 0 then
    error("needs must be an object {types: [skill type names]}", 0)
  end
  local known = {}
  for _, name in pairs(SkillTypeName) do known[name] = true end
  local types = {}
  for _, name in ipairs(needs.types) do
    if type(name) ~= "string" or not known[name] then error("not a skill type: " .. tostring(name), 0) end
    types[#types + 1] = name
  end
  local excluded = {}
  if req.needsExcluded ~= nil and type(req.needsExcluded) ~= "table" then error("needsExcluded must be a list of gem ids", 0) end
  for _, id in ipairs(req.needsExcluded or {}) do
    if type(id) ~= "string" then error("needsExcluded must be a list of gem ids", 0) end
    excluded[id] = true
  end
  local supportNames = {}
  if req.needsSupportsExcluded ~= nil and type(req.needsSupportsExcluded) ~= "table" then
    error("needsSupportsExcluded must be a list of gem names", 0)
  end
  for _, name in ipairs(req.needsSupportsExcluded or {}) do
    if type(name) ~= "string" then error("needsSupportsExcluded must be a list of gem names", 0) end
    supportNames[name] = true
  end
  local gate = {}
  if req.needsGate ~= nil and type(req.needsGate) ~= "table" then error("needsGate must be a list of codes", 0) end
  for _, code in ipairs(req.needsGate or {}) do
    if type(code) ~= "string" then error("needsGate must be a list of codes", 0) end
    gate[code] = true
  end
  return { types = types, excluded = excluded, gate = gate, supportNames = supportNames }
end

-- Roles whose skills are never a trigger: they are no skill the player casts for its damage.
local TRIGGER_NOT_ROLES = { trigger = true, buff = true, minion = true, curse = true, mark = true, offering = true }

-- The trigger skill's group, with its index, or nil.
local function triggerGroupOf()
  for i, group in ipairs(build.skillsTab.socketGroupList) do
    if isTriggerGroup(group, i) then return group, i end
  end
end

-- Takes the Support Gems out of the trigger skill's group (the skill stays) before the main skill's are chosen again, so that
-- the two groups never share a gem; the caller recalculates. Returns the group or nil.
local function takeTriggerSupportsOut()
  local group = triggerGroupOf()
  if not group then return nil end
  for i = #group.gemList, 2, -1 do group.gemList[i] = nil end
  build.skillsTab:ProcessSocketGroup(group)
  return group
end

-- The gems that are never a Support Gem of the trigger skill: the request's own exclusions, every Support Gem the main group
-- holds, and every Support Gem of the same family or the same granted effect as one of them (a set of gem ids).
local function triggerSupportExclusions(mainGroup, excluded, supportNames)
  local out = {}
  for id in pairs(excluded or {}) do out[id] = true end
  if next(supportNames or {}) then
    for id, gem in pairs(data.gems) do
      if supportNames[gem.name] then out[id] = true end
    end
  end
  local effects, families = {}, {}
  for i = 2, #mainGroup.gemList do
    local id = mainGroup.gemList[i].gemId
    out[id] = true
    local gem = data.gems[id]
    local effect = gem and gem.grantedEffect
    if effect then
      effects[effect] = true
      for _, family in ipairs(effect.gemFamily or {}) do families[family] = true end
    end
  end
  for id, gem in pairs(data.gems) do
    local effect = gem.grantedEffect
    if effect and effect.support and not out[id] then
      local clash = effects[effect]
      for _, family in ipairs(effect.gemFamily or {}) do clash = clash or families[family] end
      if clash then out[id] = true end
    end
  end
  return out
end

-- What the build lacks of each attribute, max(0, required - have), from a calculation's output.
local function attributeGaps(o)
  local function gap(have, need) return math.max(0, (tonumber(need) or 0) - (tonumber(have) or 0)) end
  return { gap(o.Str, o.ReqStr), gap(o.Dex, o.ReqDex), gap(o.Int, o.ReqInt) }
end

-- True when a gap of `gaps` is larger than the same gap of `old`.
local function gapsLarger(gaps, old)
  for i = 1, 3 do if gaps[i] > old[i] then return true end end
  return false
end

-- Chooses up to `count` Support Gems for the trigger skill's `group` by measurement on its own damage figure (chooseSupports, with
-- the trigger group as the main socket group for the choice), at the tier cap of the level, never one of
-- triggerSupportExclusions. Then the main group is restored and the build calculated in full. Guard: the main skill's figure and
-- TotalEHP must not be below what they were with the trigger skill alone, and no attribute gap (gapsLarger) may be larger than with
-- the trigger skill alone. When a gap is larger, the chosen gem nearest the end whose removal alone brings every gap back is added to
-- the exclusions and the choice runs again from an empty group (at most count + 1 times); when none helps, or for the figure or
-- TotalEHP, the last chosen gem goes and the build is calculated again, until nothing is below or larger or none is left.
-- Returns how many gems and repeats the guard took (`guarded`). Leaves the build calculated.
local function chooseTriggerSupports(mainGroup, group, level, count, excluded, supportNames)
  for i = #group.gemList, 2, -1 do group.gemList[i] = nil end
  build.skillsTab:ProcessSocketGroup(group)
  recalculate()
  if not count or count <= 0 then return 0 end
  local groups = build.skillsTab.socketGroupList
  local mainIndex = build.mainSocketGroup or 1
  local figure0 = report.figure(build.calcsTab.mainOutput)
  local ehp0 = tonumber(build.calcsTab.mainOutput.TotalEHP) or 0
  local gaps0 = attributeGaps(build.calcsTab.mainOutput)
  local exclusions = triggerSupportExclusions(mainGroup, excluded, supportNames)
  local guarded = 0
  for attempt = 0, count + 1 do
    for k = #groups, 1, -1 do if groups[k] == group then build.mainSocketGroup = k break end end
    local ok, err = pcall(function()
      recalculate()
      chooseSupports(group, level, count, supportTierCap(level), exclusions)
    end)
    build.mainSocketGroup = mainIndex
    build.skillsTab:ProcessSocketGroup(mainGroup)
    if not ok then error(err, 0) end
    recalculate()
    if not gapsLarger(attributeGaps(build.calcsTab.mainOutput), gaps0) or attempt > count then break end
    local found
    for k = #group.gemList, 2, -1 do
      local gem = table.remove(group.gemList, k)
      build.skillsTab:ProcessSocketGroup(group)
      recalculate()
      local fine = not gapsLarger(attributeGaps(build.calcsTab.mainOutput), gaps0)
      table.insert(group.gemList, k, gem)
      if fine then found = gem.gemId break end
    end
    build.skillsTab:ProcessSocketGroup(group)
    if not found then recalculate() break end
    exclusions[found] = true
    guarded = guarded + 1
    for i = #group.gemList, 2, -1 do group.gemList[i] = nil end
    build.skillsTab:ProcessSocketGroup(group)
    recalculate()
  end
  recalculate()
  while #group.gemList > 1 do
    local o = build.calcsTab.mainOutput
    if report.figure(o) >= figure0 and (tonumber(o.TotalEHP) or 0) >= ehp0 and not gapsLarger(attributeGaps(o), gaps0) then break end
    group.gemList[#group.gemList] = nil
    build.skillsTab:ProcessSocketGroup(group)
    recalculate()
    guarded = guarded + 1
  end
  return guarded
end

-- Chooses the skill that triggers the main skill of `mainGroup` by measurement and puts it into the build as its own enabled
-- socket group, without Support Gems, after the helper skills. `needs` is needsRequest's answer. Candidates: the active skills
-- of listSkills whose effect carries every type of `needs.types`, other than the main skill, whose role (roleOf) is none of
-- TRIGGER_NOT_ROLES, that need nothing of `needs.gate` (the app's gate codes: a corpse, charges, a combo...), that are not in `needs.excluded` and have a gem level at the character level with the attributes the build
-- has (companionLevel). Each candidate is put in as a group, made the main skill for one full calculation, its figure read
-- (report.figure), and the group taken out with the main skill restored; the build ends as it began. The highest figure above 0
-- wins (ties: the lowest id). The group is marked `plannerTrigger` (id, name, gemLevel, figure) and the main group `plannerTriggerTried`
-- (how many candidates were measured). The trigger skill then gets up to `supportCount` Support Gems of its own
-- (chooseTriggerSupports; `excludedSupports`: gem ids the request leaves out for the main skill). Leaves the build calculated.
local function chooseTrigger(mainGroup, level, needs, supportCount, excludedSupports)
  local groups = build.skillsTab.socketGroupList
  local mainIndex = build.mainSocketGroup or 1
  local mainGem = mainGroup.gemList[1]
  local mainId = mainGem and mainGem.gemId
  mainGroup.plannerTriggerTried = 0
  if not mainId then return end
  local o = build.calcsTab.mainOutput
  local limits = { str = math.max(tonumber(o.Str) or 0, tonumber(o.ReqStr) or 0), dex = math.max(tonumber(o.Dex) or 0, tonumber(o.ReqDex) or 0),
    int = math.max(tonumber(o.Int) or 0, tonumber(o.ReqInt) or 0) }
  local candidates = {}
  for _, skill in ipairs(playerSkills()) do
    if skill.id ~= mainId and not needs.excluded[skill.id] and not TRIGGER_NOT_ROLES[roleOf(skill.effect)] then
      local has = {}
      for t in pairs(skill.effect.skillTypes or {}) do
        if SkillTypeName[t] then has[SkillTypeName[t]] = true end
      end
      local all = true
      for _, name in ipairs(needs.types) do if not has[name] then all = false end end
      -- a trigger skill must be castable at will: what it needs (report.skillUse, from its skill types) holds no gate code
      if all then
        for _, code in ipairs(report.skillUse(skill.effect, nil, SkillTypeName).needs) do
          if needs.gate[code] then all = false end
        end
      end
      if all then
        local gemLevel = companionLevel(skill.gem, skill.effect, level, limits)
        if gemLevel then candidates[#candidates + 1] = { id = skill.id, name = skill.name, gemLevel = gemLevel } end
      end
    end
  end
  table.sort(candidates, function(a, b) return a.id < b.id end)
  local best
  for i, candidate in ipairs(candidates) do
    plannerStep("helpers", i - 1, #candidates)
    local instance = gemInstance(candidate.id, level)
    instance.level = candidate.gemLevel
    local group = { label = candidate.name, enabled = true, gemList = { instance } }
    groups[#groups + 1] = group
    build.skillsTab:ProcessSocketGroup(group)
    for k = #groups, 1, -1 do if groups[k] == group then build.mainSocketGroup = k break end end
    local ok, err = pcall(recalculate)
    local figure = ok and report.figure(build.calcsTab.mainOutput) or 0
    -- by identity: PoB2 itself adds and takes away groups of granted skills during a calculation
    for k = #groups, 1, -1 do if groups[k] == group then table.remove(groups, k) end end
    build.mainSocketGroup = mainIndex
    build.skillsTab:ProcessSocketGroup(mainGroup)
    if not ok then error(err, 0) end
    candidate.figure = figure
    if figure > 0 and (not best or figure > best.figure) then best = candidate end
  end
  plannerStep("helpers", #candidates, #candidates)
  mainGroup.plannerTriggerTried = #candidates
  if best then
    local instance = gemInstance(best.id, level)
    instance.level = best.gemLevel
    local group = { label = TRIGGER_LABEL, enabled = true, gemList = { instance },
      plannerTrigger = { id = best.id, name = best.name, gemLevel = best.gemLevel, figure = best.figure } }
    groups[#groups + 1] = group
    build.skillsTab:ProcessSocketGroup(group)
    recalculate()
    group.plannerTrigger.supportNames = needs.supportNames
    group.plannerTrigger.guarded = chooseTriggerSupports(mainGroup, group, level, supportCount, excludedSupports, needs.supportNames)
    return
  end
  recalculate()
end

-- Moves the trigger skill's group behind every other group (after helper skills were chosen again); the caller recalculates.
local function moveTriggerLast()
  local groups = build.skillsTab.socketGroupList
  for i = #groups, 1, -1 do
    if isTriggerGroup(groups[i], i) then table.insert(groups, table.remove(groups, i)) end
  end
end

-- The two fields of the answers that report the helper skills: "companions" (the helper groups in build order) and
-- "companionsRejected"; both are empty lists when the build has none. Appended to a JSON object text.
local function companionFields(reply)
  local chosen, rejected = {}, {}
  for _, group in ipairs(companionGroups()) do
    -- from the group itself, so that it also reads a build that was saved and loaded; only the gain is lost then (null)
    local first = group.gemList[1]
    local c = group.plannerCompanion
    local spirit = 0
    for _, skill in ipairs(build.calcsTab.mainEnv and build.calcsTab.mainEnv.player and build.calcsTab.mainEnv.player.activeSkillList or {}) do
      if skill.socketGroup == group then spirit = spirit + (skill.skillData and skill.skillData.SpiritReservedBase or 0) end
    end
    chosen[#chosen + 1] = string.format('{"id":%s,"name":%s,"role":%s,"gemLevel":%d,"spirit":%s,"gain":%s}', jstr(first.gemId),
      jstr(data.gems[first.gemId].name), jstr(companionRoleOf(group)), first.level or 1, string.format("%.17g", spirit),
      c and string.format("%.17g", c.gain) or "null")
  end
  local main = build.skillsTab.socketGroupList[build.mainSocketGroup or 1]
  for _, r in ipairs(main and main.plannerCompanionsRejected or {}) do
    rejected[#rejected + 1] = string.format('{"id":%s,"name":%s,"role":%s,"gain":%s,"reason":%s}', jstr(r.id), jstr(r.name), jstr(r.role),
      string.format("%.17g", r.gain), jstr(r.reason))
  end
  local excluded = {}
  for _, e in ipairs(main and main.plannerCompanionsExcluded or {}) do excluded[#excluded + 1] = string.format('{"id":%s,"name":%s}', jstr(e.id), jstr(e.name)) end
  local refused = {}
  for _, r in ipairs(main and main.plannerCompanionsRefused or {}) do
    refused[#refused + 1] = string.format('{"id":%s,"name":%s,"reason":%s}', jstr(r.id), jstr(r.name), jstr(r.reason))
  end
  local trigger = "null"
  for i, group in ipairs(build.skillsTab.socketGroupList) do
    local t = isTriggerGroup(group, i) and group.plannerTrigger
    if t then
      local supports = {}
      for k = 2, #group.gemList do
        local gem = data.gems[group.gemList[k].gemId]
        if gem then supports[#supports + 1] = string.format('{"id":%s,"name":%s,"tier":%d}', jstr(group.gemList[k].gemId), jstr(gem.name), gem.Tier or 0) end
      end
      trigger = string.format('{"id":%s,"name":%s,"gemLevel":%d,"figure":%s,"supports":[%s]%s}', jstr(t.id), jstr(t.name), t.gemLevel,
        type(t.figure) == "number" and string.format("%.17g", t.figure) or "null", table.concat(supports, ","),
        type(t.guarded) == "number" and string.format(',"guarded":%d', t.guarded) or "")
    end
  end
  return reply:sub(1, -2) .. string.format(',"companions":[%s],"companionsRejected":[%s],"companionsExcluded":[%s],"companionsRefused":[%s],"trigger":%s,"triggerTried":%d}',
    table.concat(chosen, ","), table.concat(rejected, ","), table.concat(excluded, ","), table.concat(refused, ","), trigger,
    main and main.plannerTriggerTried or 0)
end

-- The tier a request's `gear` asks for (true or absent: typical; false: none, answered as nil); errors on anything else.
local function gearTierName(gear)
  if gear == nil or gear == true then return "typical" end
  if gear == false then return nil end
  if type(gear) == "string" and GEAR_TIERS[gear] then return gear end
  error('gear must be true, false, "starter", "typical" or "strong": ' .. tostring(gear), 0)
end

-- A number as JSON text, or null when there is none.
local function jnum(v) return type(v) == "number" and string.format("%.17g", v) or "null" end

-- The "gearPlan" of an answer: per item {slot, base, mods: [{id, text, kind, why, damage, ehp}], damage, ehp} as equipGear
-- recorded it (`plannerPlan`), in the order of the choice. An item without that record (one made before the plan existed, or loaded) gets its mods from
-- the item with why "template" and no figures.
local function gearPlanJson(unordered)
  -- in the order of the choice (GEAR_PIECE_ORDER), whatever order the caller holds the items in
  local rank = {}
  for i, name in ipairs(GEAR_PIECE_ORDER) do rank[name] = i end
  local items = {}
  for i, item in ipairs(unordered) do items[i] = item end
  table.sort(items, function(a, b)
    local ra, rb = rank[a.plannerSlot] or math.huge, rank[b.plannerSlot] or math.huge
    if ra ~= rb then return ra < rb end
    return tostring(a.plannerSlot) < tostring(b.plannerSlot)
  end)
  local out = {}
  for i, item in ipairs(items) do
    local plan = item.plannerPlan
    local mods = {}
    -- a unique item the planner wears has no mods of the planner's choice: the entry says so (`unique`) and lists none
    local unique = U.isWorn(item)
    if unique then
      -- nothing
    elseif plan then
      for j, mod in ipairs(plan.mods) do
        mods[j] = string.format('{"id":%s,"text":%s,"kind":%s,"why":%s,"damage":%s,"ehp":%s,"tier":%s,"tiers":%s,"itemLevel":%s}', jstr(mod.id),
          jstr(mod.text), jstr(mod.kind), jstr(mod.why), jnum(mod.damage), jnum(mod.ehp), jnum(mod.tier), jnum(mod.tiers), jnum(mod.itemLevel))
      end
    else
      for _, kind in ipairs({ "prefixes", "suffixes" }) do
        for _, affix in ipairs(item[kind] or {}) do
          local mod = affix.modId ~= "None" and item.affixes[affix.modId]
          if mod then
            local entry = { id = affix.modId, kind = mod.type }
            mods[#mods + 1] = string.format('{"id":%s,"text":%s,"kind":%s,"why":"template","damage":null,"ehp":null}', jstr(affix.modId),
              jstr(entryText(item.plannerSlot, baseKeyOf(item), entry, tostring(affix.range or 0.5))), jstr(mod.type:lower()))
          end
        end
      end
    end
    local req = (plan and plan.requires) or item.requirements or {}
    -- the sockets the item has and the runes in them (an empty socket is not listed), from the item itself so that a loaded item says it too
    local runes = {}
    for _, name in ipairs(item.runes or {}) do
      local entry = name ~= "None" and data.itemMods.Runes[name]
      local text = entry and entry.armour and entry.armour[1]
      if text then runes[#runes + 1] = string.format('{"name":%s,"text":%s}', jstr(name), jstr(text)) end
    end
    out[i] = string.format('{"slot":%s,"base":%s,"mods":[%s],"damage":%s,"ehp":%s,"requires":{"level":%s,"str":%s,"dex":%s,"int":%s},"sockets":%d,"runes":[%s]}',
      jstr(item.plannerSlot), jstr(item.baseName), table.concat(mods, ","), jnum(plan and plan.damage), jnum(plan and plan.ehp),
      jnum(req.level), jnum(req.str), jnum(req.dex), jnum(req.int), item.itemSocketCount or 0, table.concat(runes, ","))
    -- the ranking of the groups measured alone, in a step of its own
    local ranking = {}
    for j, entry in ipairs(plan and plan.ranking or {}) do
      ranking[j] = string.format('{"id":%s,"text":%s,"kind":%s,"damage":%s,"ehp":%s}', jstr(entry.id), jstr(entry.text), jstr(entry.kind),
        jnum(entry.damage), jnum(entry.ehp))
    end
    out[i] = out[i]:sub(1, -2) .. ',"ranking":[' .. table.concat(ranking, ",") .. "]" .. (unique and ',"unique":true' or "") .. "}"
  end
  return "[" .. table.concat(out, ",") .. "]"
end

-- The "gearCheck" of an answer: the three elemental resistances as the last calculation has them (with the penalty), the cap PoB2
-- gives for each (the resistance it counts plus the part missing to the cap) and whether the resistance stands at the cap.
local function gearCheckJson()
  local out = {}
  for i, entry in ipairs(resistanceState()) do
    out[i] = string.format('{"element":%s,"resist":%s,"cap":%s,"atCap":%s}', jstr(entry.element:lower()), jnum(entry.total), jnum(entry.cap), tostring(entry.total >= entry.cap))
  end
  return "[" .. table.concat(out, ",") .. "]"
end

-- The "maxHit" of an answer: the largest hit of each damage type the character survives at full life, as PoB2's calculation has it
-- (CalcDefence.lua: <Type>MaximumHitTaken, which can be math.huge), and the label of the enemy setting PoB2 calculated against
-- (ConfigOptions.lua: var enemyIsBoss, the row at selIndex). A value that is no finite number is null; so is a missing enemy.
local function maxHitJson()
  local output = build.calcsTab and build.calcsTab.mainOutput or {}
  local function finite(v) return type(v) == "number" and v == v and v ~= math.huge and v ~= -math.huge end
  local parts = {}
  for _, kind in ipairs({ "physical", "fire", "cold", "lightning", "chaos" }) do
    local v = output[kind:sub(1, 1):upper() .. kind:sub(2) .. "MaximumHitTaken"]
    parts[#parts + 1] = string.format('"%s":%s', kind, finite(v) and jnum(v) or "null")
  end
  local control = build.configTab and build.configTab.varControls and build.configTab.varControls.enemyIsBoss
  local row = control and control.list and control.list[control.selIndex]
  parts[#parts + 1] = '"enemy":' .. ((row and type(row.label) == "string") and jstr(row.label) or "null")
  return "{" .. table.concat(parts, ",") .. "}"
end

-- The values of PoB2's configuration list "Elemental Resistance penalty" (ConfigOptions.lua: var resistancePenalty).
local function resistancePenaltyValues()
  local control = build.configTab.varControls and build.configTab.varControls.resistancePenalty
  local out = {}
  for i, option in ipairs(control and control.list or {}) do out[i] = option.val end
  return out
end

-- The request field `resistancePenalty` (createBuild, checkpoint): nil, or one of the values of PoB2's list; anything else is refused
-- with the allowed values named.
local function checkedPenalty(penalty)
  if penalty == nil then return nil end
  for _, value in ipairs(resistancePenaltyValues()) do
    if value == penalty then return penalty end
  end
  error("resistancePenalty must be one of " .. table.concat(resistancePenaltyValues(), ", ") .. ": " .. tostring(penalty), 0)
end

-- What createBuild and setGearTier answer: the build as loadBuild says it plus what was assumed.
-- What each piece of the planner's gear would bring one tier higher (the "Upgrade first" line of the guide), measured on the
-- finished build (gear, Support Gems, helper skills and quests chosen) on the misc calculator, so it never changes the build:
-- the piece is made again with the same base, the same sockets and runes and the same resistance suffixes, at the next tier's
-- number of places and rolls, its other mods chosen by measurement as for every piece (chooseGear, which on this build calculates
-- with the Support Gems in place), and put in the slot of the build as it stands; everything else stays. Gains are ratios minus
-- one of the damage figure and of the total effective hit points, per piece in GEAR_PIECE_ORDER. A piece of the best tier, a
-- unique item and a piece without a record have no entry, so a build of the best tier answers an empty list.
local function slotUpgrades(items)
  recalculate()
  local main = build.calcsTab.mainOutput
  local figure, ehp = report.figure(main), tonumber(main.TotalEHP) or 0
  local resistance = {}
  for _, group in ipairs(RESISTANCE_GROUPS) do resistance[group] = true end
  local out = {}
  withCalcsView(function()
    local calcFunc = calculator()
    for _, name in ipairs(GEAR_PIECE_ORDER) do
      for _, item in ipairs(items) do
        local record = item.plannerSlot == name and not U.isWorn(item) and item.plannerNext
        local nextTier = record and NEXT_GEAR_TIER[record.parts.tier]
        if nextTier then
          local groups = {}
          for _, pick in ipairs(record.picks) do
            if resistance[pick.group] then groups[#groups + 1] = pick.group end
          end
          local parts = rareParts(name, record.parts.baseName, record.level, record.skillTags, nextTier, groups)
          parts.socketed = record.parts.socketed
          local picks = chooseGear(calcFunc, parts, true)
          local f, e = measureItem(calcFunc, name, assembleRare(name, record.parts.baseName, picks, nextTier.range, parts.socketed))
          out[#out + 1] = string.format('{"slot":%s,"damage":%s,"ehp":%s}', jstr(name), jnum(gainOf(f, figure)), jnum(gainOf(e, ehp)))
        end
      end
    end
  end)
  return "[" .. table.concat(out, ",") .. "]"
end

local function madeReply(items, untemplated, chosen, tierName)
  plannerStep("numbers", 0, 1)
  local gear = {}
  for i, item in ipairs(items) do
    local mods = {}
    for _, line in ipairs(item.explicitModLines) do mods[#mods + 1] = line.line end
    gear[i] = string.format('{"slot":%s,"name":%s,"base":%s,"mods":%s}', jstr(item.plannerSlot), jstr(item.title or item.name),
      jstr(item.baseName), jlist(mods))
  end
  local main = build.calcsTab.mainEnv and build.calcsTab.mainEnv.player and build.calcsTab.mainEnv.player.mainSkill
  local effect = main and main.activeEffect
  local flags = effect and ((effect.statSetCalcs and effect.statSetCalcs.skillFlags) or (effect.statSet and effect.statSet.skillFlags))
  local disabled = flags and flags.disable and (main.disableReason or "the main skill is disabled")
  -- a character below the level the main skill's gem starts at cannot use it yet
  local mainGroup = build.skillsTab.socketGroupList[build.mainSocketGroup or 1]
  local mainGem = mainGroup and mainGroup.gemList[1] and data.gems[mainGroup.gemList[1].gemId]
  local mainEffect = mainGem and mainGem.grantedEffect
  if not disabled and mainEffect and mainEffect.levels and not mainEffect.support then
    local from = mainEffect.levels[firstGemLevel(mainGem, mainEffect)].levelRequirement or 0
    if build.characterLevel < from then disabled = "the skill can be used from level " .. from end
  end
  local assumed = {}
  for i, support in ipairs(chosen) do
    assumed[i] = string.format('{"id":%s,"name":%s,"tier":%d%s}', jstr(support.id), jstr(support.name), support.tier,
      support.adds ~= nil and (',"adds":' .. jnum(support.adds)) or "")
  end
  local reply = describe()
  reply = reply:sub(1, -2) .. string.format(',"gear":[%s],"gearTier":%s,"gearResists":%d,"supports":[%s],"skillDisabled":%s,"untemplated":%s}',
    table.concat(gear, ","), tierName and jstr(tierName) or "null", tierName and GEAR_TIERS[tierName].resists or 0, table.concat(assumed, ","), disabled and jstr(disabled) or "null",
    jlist(untemplated))
  -- the choice of the gear by measurement: what each piece carries and is worth, and the resistance check
  reply = reply:sub(1, -2) .. ',"gearPlan":' .. gearPlanJson(items) .. "}"
  -- the facts of the tier the gear was made at, so that no text has to hold them as a constant
  local used = tierName and GEAR_TIERS[tierName]
  reply = reply:sub(1, -2) .. ',"gearFacts":' .. (used and string.format('{"prefixes":%d,"suffixes":%d,"roll":%s,"below":%d,"belowPicked":%d,"resists":%d,"picks":%d,"sockets":%d,"socketsBody":%d,"runeBelow":%d}', used.prefixes, used.suffixes,
    jnum(tonumber(used.range)), used.below, used.belowPicked, used.resists, used.picks, used.sockets, used.socketsBody, used.runeBelow) or "null") .. "}"
  reply = reply:sub(1, -2) .. ',"gearCheck":' .. gearCheckJson() .. ',"maxHit":' .. maxHitJson() .. "}"
  plannerStep("numbers", 1, 1)
  return companionFields(reply)
end

-- PoB2's own Full DPS of the group with every minion out: for a per-minion main skill with a limit above 0 (report.minionLimit),
-- the group is included in Full DPS with its count set to the limit, PoB2 calculates, the figure is read from mainOutput.FullDPS
-- and the group is put back (included, count) and calculated again, so the build ends as it was. Nobody multiplies here: PoB2
-- adds up the minion's and the skill's damage itself. nil for any other skill, or when PoB2 gives no figure.
local function allMinionsFigure(group)
  local limit = report.minionLimit(build.calcsTab.mainOutput)
  if not limit then return nil end
  local hadIncluded, hadCount = group.includeInFullDPS, group.groupCount
  group.includeInFullDPS = true
  group.groupCount = limit
  local ok, err = pcall(recalculate)
  local figure = ok and tonumber(build.calcsTab.mainOutput.FullDPS) or nil
  group.includeInFullDPS, group.groupCount = hadIncluded, hadCount
  recalculate()
  if not ok then error(err, 0) end
  if not figure or figure ~= figure or figure == math.huge or figure <= 0 then return nil end
  return figure
end

local CHOICE_OPTIONS = { nodeAlloc = true, requirementsItems = true, requirementsGems = true, skipEHP = true }

-- Makes a build from nothing: {className, ascendancyName?, level, skill, supports?, gear?}. A new build of the newest tree with
-- the class and ascendancy and no passive points, the level fixed, one skill group (the skill and its supports at the
-- highest gem level the character level allows) as the main skill, and with `gear` rare gear of a tier: true or absent is
-- "typical", "starter" and "strong" are the other two, false is none. Replies like loadBuild, plus "gear"
-- ([{slot,name,base,mods}]), "gearTier" (the tier, or null without gear), "supports", "skillDisabled" (PoB2's reason when
-- the main skill cannot be used, or null) and "untemplated" (base types that got no explicit modifiers). With `companions`
-- true, helper skills (curse, mark, persistent buff, offering) are chosen by calculation after the Support Gems
-- (chooseCompanions) and the answer's "companions" and "companionsRejected" say what was chosen and what was not; absent or
-- false, both are empty lists and nothing else changes. The request is checked before the build is touched.
function engine_api.createBuild(text)
  collectorPause()
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  local tree = build.spec.tree
  local classId, ascendClassId = resolveClass(tree, req.className, req.ascendancyName)
  local level = req.level
  if type(level) ~= "number" or level ~= math.floor(level) or level < 1 or level > MAX_LEVEL then
    error("level must be a whole number from 1 to 100: " .. tostring(level), 0)
  end
  local skillGem, skillEffect = entryOfGem(req.skill, "skill")
  if skillEffect.support or not skillEffect.levels then error("not an active skill gem: " .. tostring(req.skill), 0) end
  local tierName = gearTierName(req.gear)
  local skeleton = req.skeleton == true
  if skeleton and not tierName then error("a skeleton needs gear: the fit that follows takes the weapons away", 0) end
  local wantCompanions = companionsRequest(req.companions)
  local wantTrigger = needsRequest(req)
  -- `resistancePenalty`: one of PoB2's list; absent, the build keeps PoB2's default (the endgame penalty)
  local penalty = checkedPenalty(req.resistancePenalty)
  -- `uniques`: unique items to wear (U.parse), checked before the build is touched; a frame for the fit that follows wears none
  local wornList = U.parse(req.uniques, level, skillEffect, req.className, req.ascendancyName)
  if wornList and not tierName then error("uniques need gear: the unique items are worn inside the gear step", 0) end
  if wornList and skeleton then
    for _, entry in ipairs(wornList) do entry.wear = false end
  end
  -- `supports` is a number of support gems to choose by calculation (absent: the number for the level), or a list of gem ids
  local supports, supportCount = {}, nil
  if type(req.supports) == "table" then
    for _, id in ipairs(req.supports) do
      local gem, effect = entryOfGem(id, "support")
      if not effect.support then error("not a support gem: " .. tostring(id), 0) end
      supports[#supports + 1] = { id = id, gem = gem, effect = effect }
    end
  elseif req.supports == nil then
    supportCount = supportSockets(level)
  elseif type(req.supports) == "number" and req.supports >= 0 and req.supports == math.floor(req.supports) then
    supportCount = req.supports
  else
    error("supports must be a number of gems or a list of gem ids: " .. tostring(req.supports), 0)
  end

  questSaved = nil
  newBuild()
  if penalty ~= nil then build.configTab.input.resistancePenalty = penalty end
  local spec = build.spec
  spec.allocSubgraphNodes = {}
  spec:ImportFromNodeList(nil, classId, ascendClassId, 0, {}, {}, {}, {})
  spec.allocSubgraphNodes = {}
  build.characterLevel = level
  build.characterLevelAutoMode = false

  local gemList = {}
  local function addGem(id, gem, effect)
    gemList[#gemList + 1] = { gemId = id, nameSpec = gem.name, level = gemLevelFor(gem, effect, level), quality = 0, enabled = true,
      count = 1, enableGlobal1 = true, enableGlobal2 = true }
  end
  addGem(req.skill, skillGem, skillEffect)
  for _, support in ipairs(supports) do addGem(support.id, support.gem, support.effect) end
  -- PoB2 starts a new build with one empty group; the build gets exactly the one group
  local groups = build.skillsTab.socketGroupList
  for i = #groups, 1, -1 do groups[i] = nil end
  groups[1] = { label = "", enabled = true, gemList = gemList }
  build.skillsTab:ProcessSocketGroup(groups[1])
  build.mainSocketGroup = 1

  local items, untemplated = {}, {}
  if tierName then
    items, untemplated = withoutSupports(groups[1], function()
      return equipGear(level, skillEffect, skillGem.tags or {}, classAttribute(tree.classes[classId]), skeleton, GEAR_TIERS[tierName], wornList)
    end)
  end
  recalculate()
  local chosen = {}
  if supportCount and not skeleton then
    chooseMainActive(groups[1])
    chosen = chooseSupports(groups[1], level, supportCount, supportTierCap(level))
    if #chosen > 0 then recalculate() end
  end
  if wantCompanions and not skeleton then chooseCompanions(groups[1], level, wantCompanions) end
  if wantTrigger and not skeleton then chooseTrigger(groups[1], level, wantTrigger, supportCount or 0, nil) end
  local allMinions = req.allMinions == true and allMinionsFigure(groups[1]) or nil

  local reply = madeReply(items, untemplated, chosen, tierName)
  -- with `allMinions` in the request the answer says PoB2's Full DPS with all minions out, or null (not a minion skill with a limit)
  if req.allMinions == true then
    reply = reply:sub(1, -2) .. ',"allMinions":' .. (allMinions and string.format("%.17g", allMinions) or "null") .. "}"
  end
  return U.addTo(reply, wornList)
end

-- The gear createBuild made, for the commands that change a made build: the items of every equipped slot (each tagged with
-- its slot as `plannerSlot`), the main socket group, and the main skill's gem and effect. Refuses a build whose gear
-- createBuild did not make (every equipped item must be one of its own: titled "Gear <slot>" and "Crafted: true"), before
-- anything changes: an imported build keeps its items.
local function ownGear()
  local made = {}
  for slotName, control in pairs(build.itemsTab.slots) do
    local item = build.itemsTab.items[control.selItemId]
    if item then
      if not U.isOwn(slotName, item) then
        error("This build has its own items; only the gear that was assumed for a new build can be changed.", 0)
      end
      item.plannerSlot = slotName
      made[#made + 1] = item
    end
  end
  if #made == 0 then error("This build has no assumed gear to change.", 0) end
  local group = build.skillsTab.socketGroupList[build.mainSocketGroup or 1]
  local first = group and group.gemList[1]
  if not first then error("This build has no main skill.", 0) end
  local skillGem, skillEffect = entryOfGem(first.gemId, "skill")
  return made, group, skillGem, skillEffect
end

-- {tier} -> like createBuild: replaces the gear that createBuild made by the gear of the tier ("starter", "typical" or
-- "strong"), for the build's level and main skill. Tree, level, skills and support gems stay. Refuses a build whose gear
-- createBuild did not make (see ownGear), before anything changes.
function engine_api.setGearTier(text)
  collectorPause()
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  local tierName = type(req.tier) == "string" and GEAR_TIERS[req.tier] and req.tier
  if not tierName then error('tier must be "starter", "typical" or "strong": ' .. tostring(req.tier), 0) end
  local made, group, skillGem, skillEffect = ownGear()
  -- the unique items the planner wears stay where they are; the rest is made again
  local worn = {}
  for _, item in ipairs(made) do
    if U.isWorn(item) then
      worn[#worn + 1] = { slot = item.plannerSlot, wear = true, existing = item }
    else
      build.itemsTab:DeleteItem(item, true)
    end
  end
  local tree = build.spec.tree
  local items, untemplated = withoutSupports(group, function()
    return equipGear(build.characterLevel, skillEffect, skillGem.tags or {}, classAttribute(tree.classes[build.spec.curClassId]), false,
      GEAR_TIERS[tierName], worn)
  end)
  recalculate()
  local chosen = {}
  for i = 2, #group.gemList do
    local gem = data.gems[group.gemList[i].gemId]
    if gem then chosen[#chosen + 1] = { id = group.gemList[i].gemId, name = gem.name, tier = gem.Tier or 0 } end
  end
  return madeReply(items, untemplated, chosen, tierName)
end

-- {exclude = [gem id, ...], onlyIfBetter = false} -> like createBuild: takes the support gems out of the main skill's group
-- and chooses them again for the build's current level, as createBuild does, but never one of the excluded gems. Tree,
-- level, gear and the skill stay. With onlyIfBetter the new choice is kept only when the damage figure the choice compares
-- by is higher than with the gems the group had; otherwise those gems (the same tables, the same order) are put back. The
-- reply then also says "changed". Refuses a build createBuild did not make (see ownGear) and unknown gem ids, before
-- anything changes.
function engine_api.setSupports(text)
  collectorPause()
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  local excluded = {}
  for _, id in ipairs(type(req.exclude) == "table" and req.exclude or {}) do
    local _, effect = entryOfGem(id, "support")
    if not effect.support then error("not a support gem: " .. tostring(id), 0) end
    excluded[id] = true
  end
  -- Support Gem names the trigger skill never gets (a loaded build lost the ones createBuild stored); absent: the stored ones
  local requestNames
  if req.supportsExcluded ~= nil then
    if type(req.supportsExcluded) ~= "table" then error("supportsExcluded must be a list of gem names", 0) end
    requestNames = {}
    for _, name in ipairs(req.supportsExcluded) do
      if type(name) ~= "string" then error("supportsExcluded must be a list of gem names", 0) end
      requestNames[name] = true
    end
  end
  local items, group = ownGear()
  local level = build.characterLevel
  -- the trigger skill's Support Gems go first, so that the main skill's choice never meets them; chosen again at the end
  local triggerGroup = takeTriggerSupportsOut()
  if triggerGroup then recalculate() end
  -- the support gems the group holds now, as the very tables, to put them back when the new choice is not better
  local before, figureBefore, hadExcluded = {}, nil, false
  for i = 2, #group.gemList do
    before[#before + 1] = group.gemList[i]
    -- a gem the player now leaves out is never put back, whatever the figures say
    if excluded[group.gemList[i].gemId] then hadExcluded = true end
  end
  if req.onlyIfBetter then
    local calcFunc = calculator()
    figureBefore = withCalcsView(function()
      return report.figure(calcFunc(nil, false, CHOICE_OPTIONS))
    end)
  end
  for i = #group.gemList, 2, -1 do group.gemList[i] = nil end
  build.skillsTab:ProcessSocketGroup(group)
  recalculate()
  chooseMainActive(group)
  local chosen = chooseSupports(group, level, supportSockets(level), supportTierCap(level), excluded)
  local changed = true
  if req.onlyIfBetter then
    local calcFunc = calculator()
    local figureAfter = withCalcsView(function()
      return report.figure(calcFunc(nil, false, CHOICE_OPTIONS))
    end)
    if not hadExcluded and not (figureAfter > figureBefore + 1e-9 * math.max(1, math.abs(figureBefore))) then
      -- not better: the gems it had, the same tables in the same order
      for i = #group.gemList, 2, -1 do group.gemList[i] = nil end
      for _, gem in ipairs(before) do group.gemList[#group.gemList + 1] = gem end
      build.skillsTab:ProcessSocketGroup(group)
      chosen = {}
      for i = 2, #group.gemList do
        local gem = data.gems[group.gemList[i].gemId]
        if gem then chosen[#chosen + 1] = { id = group.gemList[i].gemId, name = gem.name, tier = gem.Tier or 0 } end
      end
      changed = false
    end
  end
  recalculate()
  if triggerGroup then
    triggerGroup.plannerTrigger.guarded = chooseTriggerSupports(group, triggerGroup, level, supportSockets(level), excluded, requestNames or triggerGroup.plannerTrigger.supportNames)
  end
  local reply = madeReply(items, {}, chosen, nil)
  if req.onlyIfBetter then reply = reply:sub(1, -2) .. string.format(',"changed":%s}', tostring(changed)) end
  return reply
end

-- {exclude = [gem id, ...]} -> like createBuild: takes the helper skills out of a build createBuild made and chooses them again
-- (chooseCompanions) for its level and tree without the excluded skills. The main skill, its Support Gems, gear and tree stay.
-- Replies like createBuild with "companions", "companionsRejected" and "companionsExcluded" ({id, name} in the order of the
-- request). Refuses what setSupports refuses (ownGear) and unknown or non-skill gem ids, before anything changes.
function engine_api.setCompanions(text)
  collectorPause()
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  local options = companionsRequest({ exclude = req.exclude or {} })
  local items, group = ownGear()
  removeCompanions(true)
  recalculate()
  chooseMainActive(group)
  chooseCompanions(group, build.characterLevel, options)
  moveTriggerLast()
  recalculate()
  local chosen = {}
  for i = 2, #group.gemList do
    local gem = data.gems[group.gemList[i].gemId]
    if gem then chosen[#chosen + 1] = { id = group.gemList[i].gemId, name = gem.name, tier = gem.Tier or 0 } end
  end
  return madeReply(items, {}, chosen, nil)
end

-- The quest reward options of PoB2's configuration (ConfigOptions.lua addQuestModsRewardsConfigOptions): one variable per entry of
-- data.questRewards that is in the configuration (useConfig ~= false) and has a reward (Stat: a check box, default on) or choices
-- (Options: a list, default "None"). The variable's name is built there as below. (Values overwritten: `questSaved`, above.)

-- The variable name of a quest's reward in the configuration; the rules' entries carry it as "key" (a choice matches its quest by it).
local function questKey(quest)
  return "quest" .. quest.Description .. quest.Area .. quest.Info
end

local function questVars()
  local out = {}
  for _, quest in ipairs(data.questRewards) do
    if quest.useConfig ~= false and (quest.Stat or quest.Options) then
      out[#out + 1] = { var = questKey(quest), level = quest.AreaLevel, list = quest.Stat == nil, options = quest.Options }
    end
  end
  return out
end

-- The request field `questChoices` of checkpoint: absent is "choose" (nil), a list of {key, option, why?} is "apply exactly these".
-- `key` is a "key" of the rules' questRewards entries that has options, `option` one of them (nothing or null: the quest stays
-- "None"). Anything else is an error, raised before the build is touched. Returns nil or {[variable] = {option, why}}.
local function questChoicesRequest(value)
  if value == nil then return nil end
  if type(value) ~= "table" or (next(value) ~= nil and value[1] == nil) then
    error("questChoices must be a list of {key, option}", 0)
  end
  local known = {}
  for _, entry in ipairs(questVars()) do
    if entry.list then known[entry.var] = entry end
  end
  local out = {}
  for _, item in ipairs(value) do
    if type(item) ~= "table" or type(item.key) ~= "string" then error("a questChoices entry needs a key: " .. tostring(item), 0) end
    local entry = known[item.key]
    if not entry then error("not a quest with a choice: " .. item.key, 0) end
    if out[item.key] then error("questChoices names a quest twice: " .. item.key, 0) end
    local option = item.option
    if option ~= nil then
      local found = false
      for _, candidate in ipairs(entry.options) do if candidate == option then found = true end end
      if not found then error("not an option of the quest " .. item.key .. ": " .. tostring(option), 0) end
    end
    out[item.key] = { option = option, why = type(item.why) == "string" and item.why or nil }
  end
  return out
end

-- Puts back what an earlier `questsUpTo` overwrote, so a request without it sees the configuration the build has.
local function questRestore()
  if not questSaved then return end
  local input = build.configTab.input
  for var, value in pairs(questSaved.values) do input[var] = value end
  for var in pairs(questSaved.absent) do input[var] = nil end
  questSaved = nil
  build.configTab:BuildModList()
end

-- Switches the quest rewards by area level: those with an area level up to `upTo` (all when it is nil, and those without one)
-- keep the build's value, the others are off (check boxes) or "None" (lists). A list within the level is set to the choice in
-- `given` ({[variable] = {option}}) or to "None" when there is none: the build's own choice never counts (the engine chooses,
-- see chooseQuests, or the request names the choices). ConfigTab:BuildModList turns the input into the configuration's mods, as
-- its controls do on a change; the calculation after it sees them. Returns how many count and how many come later.
local function questApply(upTo, given)
  local input = build.configTab.input
  questSaved = { values = {}, absent = {} }
  local counted, later = 0, 0
  for _, entry in ipairs(questVars()) do
    local var = entry.var
    if input[var] == nil then questSaved.absent[var] = true else questSaved.values[var] = input[var] end
    if upTo == nil or entry.level == nil or entry.level <= upTo then
      counted = counted + 1
      if entry.list then input[var] = given and given[var] and given[var].option or "None" end
    else
      later = later + 1
      input[var] = entry.list and "None" or false
    end
  end
  build.configTab:BuildModList()
  return counted, later
end

-- The choice of the quest rewards that have one, by measurement, for the quests within `upTo` (all when nil), in PoB2's list
-- order. The build is calculated and its choices are all "None" (questApply). A quest is decided with the earlier choices in
-- place: each option is set and the build calculated in full; the option with the highest damage figure wins when that figure
-- is above the one with "None", otherwise the option with the highest TotalEHP when that is above the one with "None"; ties go
-- to the first option; when no option changes either number the quest stays "None". Leaves the build calculated with the
-- choices in place. Returns the list of {key, option (nil: open), why ("damage", "survival" or nil)}.
local function chooseQuests(upTo)
  local input = build.configTab.input
  local list = {}
  for _, entry in ipairs(questVars()) do
    if entry.list and (upTo == nil or entry.level == nil or entry.level <= upTo) then list[#list + 1] = entry end
  end
  local out = {}
  local function numbers()
    local o = build.calcsTab.mainOutput
    return report.figure(o), tonumber(o.TotalEHP) or 0
  end
  local function set(var, value)
    input[var] = value
    build.configTab:BuildModList()
    recalculate()
  end
  for i, entry in ipairs(list) do
    plannerStep("quests", i - 1, #list)
    local baseFigure, baseEhp = numbers()
    local byDamage, damageBest = nil, baseFigure
    local bySurvival, survivalBest = nil, baseEhp
    local last
    for _, option in ipairs(entry.options) do
      set(entry.var, option)
      last = option
      local figure, ehp = numbers()
      if figure > damageBest then byDamage, damageBest = option, figure end
      if ehp > survivalBest then bySurvival, survivalBest = option, ehp end
    end
    local chosen, why = nil, nil
    if byDamage then chosen, why = byDamage, "damage" elseif bySurvival then chosen, why = bySurvival, "survival" end
    if last ~= chosen then set(entry.var, chosen or "None") end
    out[#out + 1] = { key = entry.var, option = chosen, why = why }
  end
  if #list > 0 then plannerStep("quests", #list, #list) end
  return out
end

-- The answer's `questChoices` as JSON: per quest with a choice within the level, in list order, its key, the option (null: open) and why.
local function questChoicesJson(list)
  local items = {}
  for i, choice in ipairs(list) do
    items[i] = string.format('{"key":%s,"option":%s,"why":%s}', jstr(choice.key), choice.option and jstr(choice.option) or "null",
      choice.why and jstr(choice.why) or "null")
  end
  return "[" .. table.concat(items, ",") .. "]"
end

-- {level, tree, tier, exclude = [gem id, ...], skill?} -> like createBuild: the build as it would be at the character level with the
-- partial tree. The optional `skill` (a gem id of an active skill) is the main skill to calculate with instead of the build's
-- own (a stand-in while the main skill cannot be used yet); a request without it calculates with the build's own skill again. `tree` is what setTree takes (its own `level` is overridden by `level`). The main skill's gem gets the gem
-- level the character level allows (gemLevelFor), the gear of `tier` is made again for the level (as setGearTier does) and the
-- support gems are chosen again for the level without the excluded ones (as setSupports does, without onlyIfBetter). Nothing of
-- what the build held before the call goes into the answer: tree, level, gem level, gear and supports are all set from the
-- request, so two calls with the same request on the same made build give the same text, whatever came before. Refuses
-- a build createBuild did not make (ownGear), a bad level, an unknown tier or gem id and what setTree refuses, before anything
-- changes. The held build is changed: the caller loads the build it wants afterwards. Replies like createBuild
-- (madeReply), then "gemLevel", "unknownNodes" (the tree ids PoB2 does not have) and "counted": PoB2's own point count
-- (CountAllocNodes: used, ascendancyUsed, weaponSet1, weaponSet2, plus extra and max as countPoints says) and "resistancePenalty":
-- the elemental resistance penalty the calculation used. The optional request field `resistancePenalty` must be one of the values
-- of PoB2's list "Elemental Resistance penalty" (see rules); every call sets the option, to the request's value or to PoB2's
-- default (the endgame penalty), so the answer depends on the request alone and not on an earlier call.
function engine_api.checkpoint(text)
  collectorPause()
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  local level = req.level
  if type(level) ~= "number" or level ~= math.floor(level) or level < 1 or level > MAX_LEVEL then
    error("level must be a whole number from 1 to " .. MAX_LEVEL .. ": " .. tostring(level), 0)
  end
  local tierName = type(req.tier) == "string" and GEAR_TIERS[req.tier] and req.tier
  if not tierName then error('tier must be "starter", "typical" or "strong": ' .. tostring(req.tier), 0) end
  if type(req.tree) ~= "table" then error("tree must be a tree as setTree takes it", 0) end
  local excluded = {}
  for _, id in ipairs(type(req.exclude) == "table" and req.exclude or {}) do
    local _, effect = entryOfGem(id, "support")
    if not effect.support then error("not a support gem: " .. tostring(id), 0) end
    excluded[id] = true
  end
  local wantCompanions = companionsRequest(req.companions)
  local wantTrigger = needsRequest(req)
  local penalty = checkedPenalty(req.resistancePenalty)
  local questsUpTo = req.questsUpTo
  if questsUpTo ~= nil and (type(questsUpTo) ~= "number" or questsUpTo ~= math.floor(questsUpTo) or questsUpTo < 1) then
    error("questsUpTo must be a whole number of at least 1: " .. tostring(questsUpTo), 0)
  end
  local givenQuests = questChoicesRequest(req.questChoices)
  -- `uniques`: unique items to wear (U.parse), checked before the build is touched, against the main skill the gear is made for
  local wornList
  if req.uniques ~= nil then
    local group0 = build.skillsTab.socketGroupList[build.mainSocketGroup or 1]
    local gem0 = group0 and (group0.plannerStandInOriginal or group0.gemList[1])
    local gemId = req.skill or (gem0 and gem0.gemId)
    if gemId then
      local _, effect0 = entryOfGem(gemId, "skill")
      wornList = U.parse(req.uniques, level, effect0, build.spec.curClassName, build.spec.curAscendClassName)
    end
  end
  -- The main skill: the request's `skill` stands in for the build's own (a gem id, an active skill gem), or the build's own
  -- skill is put back when an earlier call swapped it (the group keeps the gem it had as `plannerStandInOriginal`; a build
  -- that is loaded again has new groups, so the field never outlives its build). Done before ownGear reads the group's gem.
  do
    local swapGroup = build.skillsTab.socketGroupList[build.mainSocketGroup or 1]
    local firstGem = swapGroup and swapGroup.gemList[1]
    local wanted = req.skill
    if wanted ~= nil then
      local gem, effect = entryOfGem(wanted, "skill")
      if effect.support or not effect.levels then error("not an active skill gem: " .. tostring(wanted), 0) end
    end
    if firstGem and (wanted ~= nil or swapGroup.plannerStandInOriginal) then
      local original = swapGroup.plannerStandInOriginal or firstGem
      local target = original
      if wanted ~= nil and wanted ~= original.gemId then
        local gem = entryOfGem(wanted, "skill")
        target = swapGroup.gemList[1] ~= original and swapGroup.gemList[1].gemId == wanted and swapGroup.gemList[1]
          or { gemId = wanted, nameSpec = gem.name, level = 1, quality = 0, enabled = true, count = 1, enableGlobal1 = true, enableGlobal2 = true }
        swapGroup.plannerStandInOriginal = original
      else
        swapGroup.plannerStandInOriginal = nil
      end
      if swapGroup.gemList[1] ~= target then
        swapGroup.gemList[1] = target
        swapGroup.mainActiveSkill, swapGroup.mainActiveSkillCalcs = nil, nil
      end
    end
  end
  local made, group, skillGem, skillEffect = ownGear()
  -- helper skills of an earlier call go: the answer depends on the request alone
  removeCompanions()
  -- so does the quest configuration: what an earlier questsUpTo changed is put back, then this request's own is applied
  questRestore()
  -- the choice rewards never keep the build's own value: they are "None", or what the request names (questApply)
  local questsCounted, questsLater = questApply(questsUpTo, givenQuests)
  -- CalcSetup reads env.configInput.resistancePenalty (= configTab.input, the active config set's input) on every calculation
  local configTab = build.configTab
  configTab.input.resistancePenalty = penalty ~= nil and penalty or configTab.defaultState.resistancePenalty
  local tree = req.tree
  tree.level = level
  local _, unknown = applyTree(tree)

  local gemLevel = gemLevelFor(skillGem, skillEffect, level)
  group.gemList[1].level = gemLevel
  for _, item in ipairs(made) do build.itemsTab:DeleteItem(item, true) end
  -- the support gems of an earlier call go before the gear is chosen: the choice is made on the main skill's figure alone
  for i = #group.gemList, 2, -1 do group.gemList[i] = nil end
  build.skillsTab:ProcessSocketGroup(group)
  local items, untemplated = equipGear(level, skillEffect, skillGem.tags or {}, classAttribute(build.spec.tree.classes[build.spec.curClassId]),
    false, GEAR_TIERS[tierName], wornList)
  recalculate()
  chooseMainActive(group)
  local chosen = chooseSupports(group, level, supportSockets(level), supportTierCap(level), excluded, req.reasons == true)
  recalculate()
  if wantCompanions then chooseCompanions(group, level, wantCompanions) end
  if wantTrigger then chooseTrigger(group, level, wantTrigger, supportSockets(level), excluded) end
  -- the quest rewards with a choice: chosen by measurement on the finished gear, gems and helper skills, or as the request names them
  local questAnswer
  if givenQuests then
    questAnswer = {}
    for _, entry in ipairs(questVars()) do
      if entry.list and (questsUpTo == nil or entry.level == nil or entry.level <= questsUpTo) then
        local given = givenQuests[entry.var]
        questAnswer[#questAnswer + 1] = { key = entry.var, option = given and given.option or nil, why = given and given.why or nil }
      end
    end
  else
    questAnswer = chooseQuests(questsUpTo)
  end

  -- what each piece would bring one tier higher, on the finished build; only when asked, so that other answers keep their bytes
  local upgrades = req.slotUpgrades == true and slotUpgrades(items) or nil
  local used, asc, _, _, w1, w2 = build.spec:CountAllocNodes()
  local extra = build.calcsTab.mainOutput.ExtraPoints or 0
  local reply = madeReply(items, untemplated, chosen, tierName)
  if upgrades then reply = reply:sub(1, -2) .. ',"slotUpgrades":' .. upgrades .. "}" end
  local usedPenalty = build.calcsTab.mainEnv.configInput.resistancePenalty
  return U.addTo(reply:sub(1, -2) .. string.format(
    ',"gemLevel":%d,"unknownNodes":%s,"counted":{"used":%d,"ascendancyUsed":%d,"weaponSet1":%d,"weaponSet2":%d,"extra":%s,"max":%s},"resistancePenalty":%d,"questChoices":%s%s}',
    gemLevel, jlist(unknown), used, asc, w1, w2, string.format("%.17g", extra), string.format("%.17g", PASSIVE_POINTS_BASE + build.maxWeaponSets + extra), usedPenalty,
    questChoicesJson(questAnswer), questsUpTo and string.format(',"quests":{"counted":%d,"later":%d}', questsCounted, questsLater) or ""), wornList)
end

-- ---- the rules: rules and skillRules ----
-- What PoB2 holds about the game, as one JSON text that is the same every time for the same data: lists in PoB2's own order or
-- sorted, objects with their keys in the order written here, numbers without a decimal point when whole. Nothing here changes
-- the build, and the text does not depend on the build the worker holds: the tree is the newest one (main:LoadTree), not the
-- held build's; `build.acts`, `build.maxWeaponSets` and the resistance list are set when PoB2 starts a build from its own data
-- tables (data.questRewards, the literal list of ConfigOptions.lua) and are the same for every build. Every part names its `source`.

local NULL = {}
-- An object whose keys keep the order they are written in: O("key", value, "key", value, ...); nil is written as null.
local function O(...)
  return { ordered = true, n = select("#", ...), ... }
end

local function jsonNumber(n)
  if n == math.floor(n) and math.abs(n) < 2 ^ 53 then return string.format("%d", n) end
  return string.format("%.17g", n)
end

local function jsonText(v)
  local kind = type(v)
  if v == nil or v == NULL then return "null" end
  if kind == "boolean" then return v and "true" or "false" end
  if kind == "number" then return jsonNumber(v) end
  if kind == "string" then return jstr(v) end
  local out = {}
  if v.ordered then
    for i = 1, v.n, 2 do out[#out + 1] = jstr(v[i]) .. ":" .. jsonText(v[i + 1]) end
    return "{" .. table.concat(out, ",") .. "}"
  end
  for i, item in ipairs(v) do out[i] = jsonText(item) end
  return "[" .. table.concat(out, ",") .. "]"
end

-- The steps of a {first level that does not get it, value} list as {fromLevel, toLevel, value} (the last one runs to the highest level).
local function stepRanges(steps)
  local out, from = {}, 1
  for _, step in ipairs(steps) do
    local last = step[1] == math.huge
    out[#out + 1] = O("fromLevel", from, "toLevel", last and MAX_LEVEL or step[1] - 1, "value", step[2])
    from = step[1]
  end
  return out
end

local GEAR_TIER_ORDER = { "starter", "typical", "strong" }

local function questRewardList()
  local out = {}
  for _, quest in ipairs(data.questRewards) do
    local options
    if quest.Options then
      options = {}
      for i, option in ipairs(quest.Options) do options[i] = option end
    end
    out[#out + 1] = O("key", questKey(quest), "act", quest.Act, "description", quest.Description, "area", quest.Area, "areaLevel", quest.AreaLevel,
      "info", quest.Info, "reward", quest.Stat or NULL, "options", options or NULL,
      "weaponSetPoints", quest.questPoints or 0, "inConfig", quest.useConfig ~= false)
  end
  return out
end

local function actList()
  local out = {}
  for i, act in ipairs(build.acts) do
    out[i] = O("act", i - 1, "level", act.level, "weaponSetPoints", act.questPoints)
  end
  return out
end

-- The elemental resistance penalty per act: the options of PoB2's configuration list "Elemental Resistance penalty".
local function resistancePenaltyList()
  local control = build.configTab.varControls and build.configTab.varControls.resistancePenalty
  local out = {}
  for i, option in ipairs(control and control.list or {}) do
    out[i] = O("index", i, "label", option.label, "penalty", option.val)
  end
  return out
end

local function classList(tree)
  local ids = {}
  for id in pairs(tree.classes) do ids[#ids + 1] = id end
  table.sort(ids)
  local out = {}
  for _, id in ipairs(ids) do
    local class = tree.classes[id]
    local ascendancyIds = {}
    for ascendId in pairs(class.classes or {}) do
      if ascendId ~= 0 then ascendancyIds[#ascendancyIds + 1] = ascendId end
    end
    table.sort(ascendancyIds)
    local ascendancies = {}
    for i, ascendId in ipairs(ascendancyIds) do
      local ascend = class.classes[ascendId]
      ascendancies[i] = O("name", ascend.name, "id", ascend.id or NULL)
    end
    out[#out + 1] = O("name", class.name, "str", class.base_str or 0, "dex", class.base_dex or 0, "int", class.base_int or 0,
      "ascendancies", ascendancies)
  end
  return out
end

local function gearTierList()
  local out = {}
  for i, name in ipairs(GEAR_TIER_ORDER) do
    local tier = GEAR_TIERS[name]
    out[i] = O("name", name, "below", tier.below, "belowPicked", tier.belowPicked, "range", tonumber(tier.range), "prefixes", tier.prefixes, "suffixes", tier.suffixes, "resists", tier.resists, "picks", tier.picks,
      "sockets", tier.sockets, "socketsBody", tier.socketsBody, "runeBelow", tier.runeBelow)
  end
  return out
end

local function companionRules()
  local thresholds = {}
  for i, role in ipairs(COMPANION_ROLES) do thresholds[i] = O("role", role, "threshold", COMPANION_THRESHOLD[role]) end
  return O("roles", COMPANION_ROLES, "max", COMPANION_MAX, "offerings", COMPANION_OFFERINGS, "thresholds", thresholds,
    "note", "Helper skills are chosen by calculation when a request asks for them; each is its own socket group without Support Gems.")
end

-- -> the rules as JSON text. No input.
function engine_api.rules()
  checkHealthy()
  local tree = main:LoadTree(latestTreeVersion)
  local reply = O(
    "gameVersion", O("source", "GameVersions.lua, Launch.lua", "latestTreeVersion", latestTreeVersion or NULL, "treeVersions", treeVersionList or {}, "liveTargetVersion", liveTargetVersion or NULL,
      "pobVersion", launch and launch.versionNumber or NULL),
    "levels", O("source", "Modules/Build.lua (EstimatePlayerProgress, acts)", "maxLevel", MAX_LEVEL,
      "passivePointsAtMaxLevel", PASSIVE_POINTS_BASE, "passivePointsPerLevel", PASSIVE_POINTS_BASE / (MAX_LEVEL - 1),
      "maxWeaponSetPoints", build.maxWeaponSets, "maxPassivePoints", PASSIVE_POINTS_BASE + build.maxWeaponSets,
      "note", "PoB2 adds the weapon set points of the quests to the passive point maximum: maxPassivePoints = passivePointsAtMaxLevel + maxWeaponSetPoints.",
      "acts", actList()),
    "questRewards", O("source", "Data/QuestRewards.lua", "entries", questRewardList()),
    "resistancePenalty", O("source", "Modules/ConfigOptions.lua (resistancePenalty)", "entries", resistancePenaltyList()),
    "classes", O("source", "TreeData (the newest passive tree)", "ascendancyPoints", NULL, "entries", classList(tree)),
    "assumptions", O("source", "planner assumption", "supportSockets", stepRanges(SUPPORT_SOCKET_STEPS),
      "supportTier", stepRanges(SUPPORT_TIER_STEPS), "gearTiers", gearTierList(), "modLevelDivisor", MOD_LEVEL_DIVISOR,
      "gearChoice", O("pickMin", GEAR_PICK_MIN, "pieceOrder", GEAR_PIECE_ORDER, "rankingMax", GEAR_RANKING_MAX,
        "weaponCandidates", WEAPON_CANDIDATES, "weaponlessAttack", WEAPONLESS_ATTACK_WEAPON,
        "capSuffixOrder", CAP_SUFFIX_ORDER,
        "capSuffixTrials", CAP_SUFFIX_TRIALS,
        "note", "The mods of each piece are chosen by calculation on the main skill's damage figure and the total effective hit points: resistance suffixes first, then the free places in turns, damage first, each time the best group that gains at least pickMin; the places still free take the template's groups. The weapon base is chosen by calculation too: of the bases of the weapon type the character can carry, the weaponCandidates with the highest level requirement are each made as the tier's rare and calculated; the best damage figure wins, then the higher level requirement, then the name. A skill without weapon types whose Strength gem grants an attack without weapon types beside it takes the weaponlessAttack type; any other skill without weapon types a wand and a focus. The armour pieces (helmet, body armour, gloves, boots) carry the tier's rune sockets (sockets; socketsBody on the body armour; never more than the base's socket limit) with resistance runes, filled once after the pieces carry the template's mods and before the choice by calculation: per element the rune is the one runeBelow places below the best the character level allows (the lowest when there is none below), and going through the sockets from helmet to boots each takes the rune of the element furthest below its resistance cap (ties: fire, cold, lightning), the rune's value added to a running total; when no element is below its cap the socket and all later ones stay empty. After the choice by calculation, each element still below its cap gets a resistance suffix in place of another suffix of a piece of capSuffixOrder (or in a free place): the candidates are calculated like the choice, the best capSuffixTrials of them are tried in that order, and a swap stays only when the calculation puts the element at its cap without taking another element from its cap."),
      "questChoice", O("note", "A made build takes the quest rewards that have a choice, chosen once by calculation on the finished gear, Support Gems and helper skills: quest by quest in the order of the list, each option with the earlier choices in place, the option with the most damage when that beats taking none, else the one with the most total effective hit points when that beats taking none, else none."),
      "companions", companionRules(),
      "trigger", O("note", "A request with `needs` (the skill types a skill that triggers the main skill must all carry) gets one such skill, chosen by calculation: the active skills with all the types that are no trigger, buff, minion, curse, mark or offering skill and not in needsExcluded, and whose own needs (corpse, charges, combo...) hold none of the request's needsGate codes, each as the main skill alone without Support Gems, the highest damage figure above 0 wins (ties: the lowest id). It is its own enabled socket group after the helper skills; the main skill and its figure stay. It gets Support Gems too, chosen by calculation on its own damage with the main skill's count and tier cap, never one the main skill holds (or one of its family or effect), the request leaves out or it names in needsSupportsExcluded (the Support Gems the planner holds a note about), and never at a cost to the main skill's figure or TotalEHP, and never leaving an attribute missing that the build did not lack without them.")))
  return jsonText(reply)
end

-- {version} (a PoB2 tree folder name such as "0_5"; default: the newest tree) -> JSON text {"version", "ids"}: the ids of the passive
-- nodes of that tree that carry stat lines, sorted numerically, as PoB2 holds them. The app compares them with the tree export on
-- screen. The build is not touched (the tree is loaded as `rules` loads it).
function engine_api.treeNodeIds(text)
  checkHealthy()
  json = json or require("dkjson")
  local req = (text and text ~= "") and assert(json.decode(text)) or {}
  local version = req.version or latestTreeVersion
  local tree = main:LoadTree(version)
  if not tree then error("Path of Building 2 does not know tree version " .. tostring(version), 0) end
  local ids = {}
  for id, node in pairs(tree.nodes) do
    if type(id) == "number" and node.stats and node.stats[1] ~= nil then ids[#ids + 1] = id end
  end
  table.sort(ids)
  return jsonText(O("version", version, "ids", ids))
end

-- {version} (a PoB2 tree folder name; default: the newest tree) -> JSON text {"version", "nodes"}: the passive nodes of that tree that
-- change with the class (PoB2's `isSwitchable` with `options` keyed by a class or ascendancy name), sorted by id, each with its
-- options sorted by key: {"id", "options": [{"key", "name", "stats"}]}. PassiveSpec swaps such a node for the option of the
-- build's class (then of its ascendancy); the app shows that text. Independent of the build; the build is not touched.
function engine_api.classVariants(text)
  checkHealthy()
  json = json or require("dkjson")
  local req = (text and text ~= "") and assert(json.decode(text)) or {}
  local version = req.version or latestTreeVersion
  local tree = main:LoadTree(version)
  if not tree then error("Path of Building 2 does not know tree version " .. tostring(version), 0) end
  local ids = {}
  for id, node in pairs(tree.nodes) do
    if type(id) == "number" and node.isSwitchable and type(node.options) == "table" then ids[#ids + 1] = id end
  end
  table.sort(ids)
  local nodes = {}
  for _, id in ipairs(ids) do
    local keys = {}
    for key, option in pairs(tree.nodes[id].options) do
      if type(key) == "string" and type(option) == "table" then keys[#keys + 1] = key end
    end
    table.sort(keys)
    local options = {}
    for _, key in ipairs(keys) do
      local option = tree.nodes[id].options[key]
      local stats = {}
      for _, line in ipairs(option.stats or {}) do stats[#stats + 1] = tostring(line) end
      options[#options + 1] = O("key", key, "name", tostring(option.name or ""), "stats", stats)
    end
    nodes[#nodes + 1] = O("id", id, "options", options)
  end
  return jsonText(O("version", version, "nodes", nodes))
end

-- {skill} (a gem id as createBuild takes it, or an exact skill name) -> JSON text: per gem level the character level the gem needs and its attribute
-- requirements as PoB2 calculates them (calcLib.getGemStatRequirement), and the support gems PoB2 lets support it (Tier 1 and
-- up, as createBuild chooses among them) with the character level each needs, sorted by id. The skill is tested as it stands
-- alone (its own skill types, no other gem); a support that only fits through what other gems add is not listed.
function engine_api.skillRules(text)
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  -- the gem id as createBuild takes it, or the skill's exact name (case does not matter) when exactly one skill has it
  local skillId = req.skill
  if type(skillId) == "string" and not data.gems[skillId] then
    local wanted, found = skillId:lower(), {}
    for _, skill in ipairs(playerSkills()) do
      if skill.name:lower() == wanted then found[#found + 1] = skill.id end
    end
    if #found > 1 then error("more than one skill is called " .. skillId .. "; ask by gem id", 0) end
    skillId = found[1] or skillId
  end
  local gem, effect = entryOfGem(skillId, "skill")
  if effect.support or not effect.levels then error("not an active skill gem: " .. tostring(req.skill), 0) end
  local maxLevel = gem.naturalMaxLevel or math.huge
  local gemLevels = {}
  for level in pairs(effect.levels) do
    if type(level) == "number" and level <= maxLevel then gemLevels[#gemLevels + 1] = level end
  end
  table.sort(gemLevels)
  local levels = {}
  for i, level in ipairs(gemLevels) do
    local needed = effect.levels[level].levelRequirement or 0
    levels[i] = O("gemLevel", level, "characterLevel", needed,
      "str", calcLib.getGemStatRequirement(needed, gem.reqStr or 0, false),
      "dex", calcLib.getGemStatRequirement(needed, gem.reqDex or 0, false),
      "int", calcLib.getGemStatRequirement(needed, gem.reqInt or 0, false))
  end
  -- the actor of a calculated build has the enemy's player as itself; a trigger support needs that
  local actor = {}
  actor.enemy = { player = actor }
  local active = { activeEffect = { grantedEffect = effect, gemData = gem }, skillTypes = effect.skillTypes or {}, actor = actor }
  local ids = {}
  for id, candidate in pairs(data.gems) do
    local supportEffect = candidate.grantedEffect
    if supportEffect and supportEffect.support and (candidate.Tier or 0) >= 1 and supportEffect.levels
      and calcLib.canGrantedEffectSupportActiveSkill(supportEffect, active) then
      ids[#ids + 1] = id
    end
  end
  table.sort(ids)
  local supports = {}
  for i, id in ipairs(ids) do
    local candidate = data.gems[id]
    local first
    for level in pairs(candidate.grantedEffect.levels) do
      if type(level) == "number" and (not first or level < first) then first = level end
    end
    supports[i] = O("id", id, "name", candidate.name, "tier", candidate.Tier, "characterLevel",
      first and candidate.grantedEffect.levels[first].levelRequirement or 0)
  end
  local startLevel = firstGemLevel(gem, effect)
  local reply = O("source", "Data/Gems.lua, Modules/CalcTools.lua", "skill", skillId, "name", gem.name,
    "firstGemLevel", startLevel, "usableFrom", effect.levels[startLevel].levelRequirement or 0,
    "role", roleOf(effect), "description", (type(effect.description) == "string" and effect.description ~= "") and effect.description or NULL,
    "naturalMaxLevel", gem.naturalMaxLevel or NULL, "levels", levels, "supports", supports)
  return jsonText(reply)
end

-- {"ids":[gem id,...]} (absent: all skills of listSkills) -> {"ids":[...]}: the skills that give a damage figure. Each is
-- calculated in a build of the class with the lowest id at level 60, the skill alone in its group and only the hands of the
-- typical gear (the weapon, shield or wand and focus it needs; the rest of the gear does not decide whether a figure exists),
-- the group's main active skill chosen as createBuild chooses it. One calculation per skill, in place. The worker's build is
-- replaced by a half-set-up one: the caller loads the build it wants afterwards.
function engine_api.usableSkills(text)
  checkHealthy()
  json = json or require("dkjson")
  local req = (text ~= nil and text ~= "") and assert(json.decode(text)) or {}
  local wanted
  if req.ids then
    wanted = {}
    for _, id in ipairs(req.ids) do wanted[id] = true end
  end
  local entries = {}
  for _, skill in ipairs(playerSkills()) do
    if not wanted or wanted[skill.id] then
      entries[#entries + 1] = skill
      if wanted then wanted[skill.id] = nil end
    end
  end
  if wanted and next(wanted) then error("unknown skill: " .. tostring(next(wanted)), 0) end
  local tree = build.spec.tree
  local classId
  for id in pairs(tree.classes) do
    if not classId or id < classId then classId = id end
  end
  local level = 60
  questSaved = nil
  newBuild()
  build.spec.allocSubgraphNodes = {}
  build.spec:ImportFromNodeList(nil, classId, 0, 0, {}, {}, {}, {})
  build.spec.allocSubgraphNodes = {}
  build.characterLevel = level
  build.characterLevelAutoMode = false
  local attribute = classAttribute(tree.classes[classId])
  local groups = build.skillsTab.socketGroupList
  local ids = {}
  for _, skill in ipairs(entries) do
    for i = #groups, 1, -1 do groups[i] = nil end
    groups[1] = { label = "", enabled = true, gemList = { gemInstance(skill.id, level) } }
    build.skillsTab:ProcessSocketGroup(groups[1])
    build.mainSocketGroup = 1
    for _, slot in ipairs({ "Weapon 1", "Weapon 2" }) do build.itemsTab.slots[slot]:SetSelItemId(0) end
    equipGear(level, skill.effect, skill.gem.tags or {}, attribute, true)
    recalculate()
    chooseMainActive(groups[1])
    if report.figure(build.calcsTab.mainOutput) > 0 then ids[#ids + 1] = skill.id end
  end
  return '{"ids":' .. jlist(ids) .. "}"
end

-- ---- lines PoB2 did not count ----

-- The piece of a line the parser left over when it understood only part of it, or nil when it understood nothing or
-- the whole line is what is left.
-- It is sent only when it is a piece of the line itself: when PoB2 parsed several lines together, the rest holds text of
-- the other lines.
local function leftOver(line, extra)
  if type(extra) ~= "string" then return nil end
  local part = extra:gsub("^%s+", ""):gsub("%s+$", "")
  if part == "" or part == line or not line:find(part, 1, true) then return nil end
  return part
end

-- The lines of the build that PoB2's parser did not understand fully, as {"lines":[{source,name,line,part?}]}. Reads the
-- marks PoB2 itself sets while it parses (node.mods[i].extra / .list, item modLine.extra) and calculates nothing: only
-- allocated nodes (not jewel sockets) and equipped items (not flasks and charms), each line once.
function engine_api.uncounted()
  local found, seen = {}, {}
  local function add(source, name, line, extra)
    line = StripEscapes(line):gsub("^%s+", ""):gsub("%s+$", "")
    local part = leftOver(line, extra)
    local key = source .. "\0" .. name .. "\0" .. line .. "\0" .. (part or "")
    if line == "" or seen[key] then return end
    seen[key] = true
    found[#found + 1] = { source = source, name = name, line = line, part = part }
  end
  for _, id in ipairs(sortedKeys(build.spec.allocNodes)) do
    local node = build.spec.allocNodes[id]
    local mods = node.mods
    -- a jewel socket node only names the socket (PoB2 sets type "Socket" from isJewelSocket)
    if mods and node.sd and node.type ~= "Socket" and (node.extra or node.unknown) then
      for i, line in ipairs(node.sd) do
        local mod = mods[i]
        if line ~= " " and mod and not mod.combined and (mod.extra or not mod.list) then
          add("node", node.dn or node.name or tostring(id), line, mod.extra)
        end
      end
    end
  end
  local items = build.itemsTab
  for _, slotName in ipairs(sortedKeys(items.slots)) do
    local slot = items.slots[slotName]
    local item = items.items[slot.selItemId]
    -- Flasks and charms: what they do when used is never part of the numbers by design (PoB2: base.flask / base.charm)
    local live = item and not (item.base and (item.base.flask or item.base.charm))
      and not (slot.nodeId and not build.spec.allocNodes[slot.nodeId])
    if live then
      for _, key in ipairs({ "implicitModLines", "explicitModLines", "enchantModLines", "runeModLines" }) do
        for _, modLine in ipairs(item[key] or {}) do
          local grants = type(modLine.line) == "string" and modLine.line:lower():match("^grants skill:")
          if modLine.extra and not modLine.disabled and not grants and item:CheckModLineVariant(modLine) then
            local line = modLine.line
            if itemLib and (modLine.range or modLine.displayValueScalar) then
              local scalar = modLine.displayValueScalar and (modLine.valueScalar or 1) * modLine.displayValueScalar
                or modLine.valueScalar
              line = itemLib.applyRange(line, modLine.range or main.defaultItemAffixQuality, scalar, modLine.corruptedRange)
                or line
            end
            add("item", item.title or item.name or slotName, line, modLine.extra)
          end
        end
      end
    end
  end
  local out = {}
  for i, f in ipairs(found) do
    out[i] = '{"source":' .. jstr(f.source) .. ',"name":' .. jstr(f.name) .. ',"line":' .. jstr(f.line)
      .. (f.part and (',"part":' .. jstr(f.part)) or "") .. "}"
  end
  return '{"lines":[' .. table.concat(out, ",") .. "]}"
end

-- ---- unique items: listUniques and rankUniques ----

-- The places a unique can be measured in, in the order the answers keep. A ring is measured in the place of Ring 1.
local UNIQUE_SLOTS = { "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Belt", "Weapon 1", "Weapon 2" }
-- The base types of the armour and jewellery places.
local UNIQUE_SLOT_OF_TYPE = { Helmet = "Helmet", ["Body Armour"] = "Body Armour", Gloves = "Gloves", Boots = "Boots", Amulet = "Amulet",
  Ring = "Ring 1", Belt = "Belt" }
-- The weapons a skill without a weapon restriction is gear-made with: caster weapons (the planner's own gear for such a skill
-- is a wand and a focus). The quarterstaff is the "Staff" base with the sub type "Warstaff"; every other "Staff" is a caster staff.
local UNIQUE_CASTER_WEAPONS = { Wand = true, Sceptre = true, Staff = true }

-- The unique items PoB2 loaded from its data files (main.uniqueDB), by name ascending, with what is left out and why:
-- {list = {item...}, skipped = {unreleased = n, race = n}}. Items of other kinds than the nine places hold are not counted
-- (flasks, charms, jewels, talismans, quivers).
local function uniqueItems()
  local db = main.uniqueDB
  if not db or db.loading then error("PoB2 has not loaded its unique items", 0) end
  local race = {}
  for _, raw in pairs(data.uniques and data.uniques.race or {}) do
    local name = type(raw) == "string" and raw:match("^%s*([^\n]+)")
    if name then race[name] = true end
  end
  local names = {}
  for name in pairs(db.list) do names[#names + 1] = name end
  table.sort(names)
  local list, skipped = {}, { unreleased = 0, race = 0 }
  for _, name in ipairs(names) do
    local item = db.list[name]
    if item.unreleased then
      skipped.unreleased = skipped.unreleased + 1
    elseif race[name] then
      skipped.race = skipped.race + 1
    else
      list[#list + 1] = item
    end
  end
  return list, skipped
end

-- The unique items that fit each place in the build as it stands: {slot -> list of items by name}, and what was left out.
-- Fixed places take the items of their base type. Weapon 1 takes the weapon types the main skill can be used with (its own
-- weapon types without "None"; a skill without any takes the caster weapons) and only those of the hand shape of the weapon
-- held now (one-handed stays one-handed); Weapon 2 takes the base type of the item held there; both are empty when the place
-- holds nothing. An item restricted to another class is left out.
local function uniqueOneHanded(typeName)
  local info = data.weaponTypeInfo[typeName]
  if info then return info.oneHand end
  return typeName ~= "Staff"
end

-- The weapon types a skill names (without "None") as a set, and whether it names any.
local function uniqueSkillTypes(effect)
  local skillTypes = {}
  for name in pairs(effect and effect.weaponTypes or {}) do
    if name ~= "None" then skillTypes[name] = true end
  end
  return skillTypes, next(skillTypes) ~= nil
end

-- The place a unique item goes in, or nil: `ctx` = {w1Type, w2Type, skillTypes, restricted} says which base types the weapon
-- places hold (nil: nothing there) and what the main skill can be used with.
function U.slotOf(item, ctx)
  local baseType = item.base.type
  local slot = UNIQUE_SLOT_OF_TYPE[baseType]
  if not slot and ctx.w1Type and baseType ~= "Talisman" and uniqueOneHanded(baseType) == uniqueOneHanded(ctx.w1Type) then
    local usable
    if baseType == "Staff" then
      -- a quarterstaff for the skills that name "Staff", a caster staff for the ones that name no weapon
      usable = ctx.restricted and ctx.skillTypes.Staff and item.base.subType == "Warstaff"
        or not ctx.restricted and item.base.subType ~= "Warstaff"
    else
      usable = ctx.restricted and ctx.skillTypes[baseType] or not ctx.restricted and UNIQUE_CASTER_WEAPONS[baseType]
    end
    if usable then slot = "Weapon 1" end
  end
  if not slot and ctx.w2Type and baseType == ctx.w2Type and (baseType == "Shield" or baseType == "Focus" or baseType == "Quiver") then
    slot = "Weapon 2"
  end
  return slot
end

local function uniqueCandidates(wanted)
  local list, skipped = uniqueItems()
  skipped.classRestricted = 0
  local slots = build.itemsTab.slots
  local function held(name)
    local control = slots[name]
    return control and build.itemsTab.items[control.selItemId]
  end
  local w1, w2 = held("Weapon 1"), held("Weapon 2")
  local mainSkill = build.calcsTab.mainEnv and build.calcsTab.mainEnv.player and build.calcsTab.mainEnv.player.mainSkill
  local effect = mainSkill and mainSkill.activeEffect and mainSkill.activeEffect.grantedEffect
  local skillTypes, restricted = uniqueSkillTypes(effect)
  local ctx = { w1Type = w1 and w1.base.type, w2Type = w2 and w2.base.type, skillTypes = skillTypes, restricted = restricted }
  local class, ascendancy = build.spec.curClassName, build.spec.curAscendClassName
  local out = {}
  for _, slot in ipairs(UNIQUE_SLOTS) do out[slot] = {} end
  for _, item in ipairs(list) do
    local slot = U.slotOf(item, ctx)
    if slot and wanted[slot] then
      local restriction = item.classRestriction
      if restriction and restriction ~= class and restriction ~= ascendancy then
        skipped.classRestricted = skipped.classRestricted + 1
      else
        out[slot][#out[slot] + 1] = item
      end
    end
  end
  return out, skipped
end

-- What an item's lines say, for the variant PoB2 chose: the text of every line PoB2 did not (fully) understand, at the middle of
-- its range, and the names of the skills the item grants, in order (from the item's own lines and from its base's implicit; the
-- misc calculator leaves what a granted skill does out of a candidate, so a swap that adds one is not exact). A line that grants
-- a skill is not "not calculated".
local function uniqueLines(item)
  local lines, seen, grants, granted = {}, {}, {}, {}
  for _, key in ipairs({ "enchantModLines", "implicitModLines", "explicitModLines" }) do
    for _, modLine in ipairs(item[key] or {}) do
      if not modLine.disabled and item:CheckModLineVariant(modLine) then
        local text = type(modLine.line) == "string" and modLine.line or ""
        local isGrant = text:lower():match("^grants skill:") ~= nil
        local skillName
        for _, mod in ipairs(modLine.modList or {}) do
          if mod.name == "ExtraSkill" and type(mod.value) == "table" then
            local skill = data.skills[mod.value.skillId]
            skillName = skillName or (skill and skill.name)
            isGrant = true
          end
        end
        if isGrant then
          local name = skillName or text:gsub("^[Gg]rants [Ss]kill:%s*", ""):gsub("^Level%s*%b()%s*", ""):gsub("^Level%s*%d+%s*", "")
          if not granted[name] then
            granted[name] = true
            grants[#grants + 1] = name
          end
        elseif modLine.extra then
          local line = text
          if itemLib then
            local scalar = modLine.displayValueScalar and (modLine.valueScalar or 1) * modLine.displayValueScalar or modLine.valueScalar
            line = itemLib.applyRange(line, modLine.range or main.defaultItemAffixQuality, scalar, modLine.corruptedRange) or line
          end
          line = StripEscapes(line):gsub("^%s+", ""):gsub("%s+$", "")
          if line ~= "" and not seen[line] then
            seen[line] = true
            lines[#lines + 1] = line
          end
        end
      end
    end
  end
  return lines, grants
end

-- ---- wearing a unique item: the request field `uniques` of createBuild and checkpoint ----

-- The places a unique can be worn in: the ranking's places and Ring 2 (the same rings as Ring 1). The fixed ones (armour,
-- jewellery) are worn before the other pieces of the gear step are made; the weapons inside the weapon step.
U.WEARABLE_FIXED = { "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt" }

-- The level a character needs for a unique item: the larger of the item's and its base's requirement.
function U.levelRequirement(item)
  return math.max(item.requirements.level or 0, item.base.req and item.base.req.level or 0)
end

-- The base types the weapon places hold in the gear the planner makes for a main skill (what equipGear does): {w1Type, w2Type}.
function U.plannedWeapons(effect, level)
  local w1, w2
  if requiresShield(effect) then
    w2 = "Shield"
    local hand = weaponChoice(effect, level, true)
    w1 = hand and hand.typeName or (next(effect.weaponTypes or {}) == nil and "One Hand Mace" or nil)
  elseif dualWieldOnly(effect) and weaponChoice(effect, level, true) then
    w1 = weaponChoice(effect, level, true).typeName
    w2 = w1
  else
    local weapon = weaponChoice(effect, level)
    if weapon then
      w1 = weapon.typeName
    elseif weaponlessAttack(effect) then
      w1 = WEAPONLESS_ATTACK_WEAPON
    elseif next(effect.weaponTypes or {}) == nil then
      w1, w2 = "Wand", "Focus"
    end
  end
  return w1, w2
end

-- The request field `uniques`: absent, null or an empty list is nothing (returns nil); else a list of {slot, name}, at most one
-- per slot, each name a unique item of PoB2's list that fits the slot for a build whose main skill is `effect`: the armour and
-- jewellery places by base type (Ring 1 and Ring 2 both take rings), Weapon 1 a type the skill can be used with in the hand
-- shape of the weapon the planner makes, Weapon 2 the type the planner holds there (a shield or a focus). Anything else is an
-- error, raised before the build is touched. Returns the entries in the order of the request: {slot, name, item (the item of
-- PoB2's list), wear (the character level reaches the item's requirement)}.
function U.parse(value, level, effect, class, ascendancy)
  if value == nil then return nil end
  if type(value) ~= "table" or (next(value) ~= nil and value[1] == nil) then error("uniques must be a list of {slot, name}", 0) end
  if #value == 0 then return nil end
  local known = { ["Ring 2"] = true }
  for _, slot in ipairs(UNIQUE_SLOTS) do known[slot] = true end
  local list = uniqueItems()
  local byName = {}
  for _, item in ipairs(list) do byName[item.name] = item end
  local w1Type, w2Type = U.plannedWeapons(effect, level)
  local skillTypes, restricted = uniqueSkillTypes(effect)
  local ctx = { w1Type = w1Type, w2Type = w2Type, skillTypes = skillTypes, restricted = restricted }
  local out, seen = {}, {}
  for _, entry in ipairs(value) do
    if type(entry) ~= "table" or type(entry.slot) ~= "string" or type(entry.name) ~= "string" then
      error("every entry of uniques needs a slot and a name", 0)
    end
    if not known[entry.slot] then error("unknown place: " .. entry.slot, 0) end
    if seen[entry.slot] then error("more than one unique for " .. entry.slot, 0) end
    seen[entry.slot] = true
    local item = byName[entry.name]
    if not item then error("unknown unique item: " .. entry.name, 0) end
    local slot = U.slotOf(item, ctx)
    if not (slot == entry.slot or (entry.slot == "Ring 2" and slot == "Ring 1")) then
      error(entry.name .. " does not fit " .. entry.slot .. " of this build", 0)
    end
    local restriction = item.classRestriction
    if restriction and restriction ~= class and restriction ~= ascendancy then
      error(entry.name .. " is for another class", 0)
    end
    out[#out + 1] = { slot = entry.slot, name = entry.name, item = item, wear = level >= U.levelRequirement(item) }
  end
  return out
end

-- A new item from PoB2's unique, in the way rankUniques measures it (the text of the list's item: ranges at the middle, the
-- variant PoB2 chose), marked as the planner's (U.MARK) and put in the slot. The item is returned.
function U.make(dbItem)
  local item = new("Item"):Item(dbItem.raw, "UNIQUE", true)
  item.uniqueID = U.MARK
  return item
end

function U.put(slotName, dbItem)
  local item = U.make(dbItem)
  build.itemsTab:AddItem(item, true)
  build.itemsTab.slots[slotName]:SetSelItemId(item.id)
  return item
end

-- The "uniques" of an answer: per entry of the request {slot, name, base, levelRequirement, worn, notCalculated, grantsSkill,
-- unmetAttributes}, read from the build as it stands. `notCalculated` is the text of the item's lines PoB2 does not calculate,
-- `grantsSkill` the first skill the item grants, `unmetAttributes` what the item requires above what the build has.
function U.reply(entries)
  local o = build.calcsTab.mainOutput
  local out = {}
  for i, entry in ipairs(entries) do
    local item = entry.item
    local unmet = {}
    for _, a in ipairs(ATTRIBUTE_ORDER) do
      local required = item.requirements[a] or 0
      local have = tonumber(o[a:sub(1, 1):upper() .. a:sub(2)]) or 0
      if required > have then
        unmet[#unmet + 1] = string.format('{"attribute":%s,"required":%s,"have":%s}', jstr(a), jnum(required), jnum(have))
      end
    end
    local lines, grants = uniqueLines(item)
    out[i] = string.format('{"slot":%s,"name":%s,"base":%s,"levelRequirement":%s,"worn":%s,"notCalculated":%s,"grantsSkill":%s,"unmetAttributes":[%s]}',
      jstr(entry.slot), jstr(entry.name), jstr(item.baseName), jnum(U.levelRequirement(item)), tostring(entry.wear), jlist(lines),
      grants[1] and jstr(grants[1]) or "null", table.concat(unmet, ","))
  end
  return "[" .. table.concat(out, ",") .. "]"
end

-- The reply with the "uniques" key added; no entries: the reply as it is.
function U.addTo(reply, entries)
  if not entries then return reply end
  return reply:sub(1, -2) .. ',"uniques":' .. U.reply(entries) .. "}"
end

-- The full calculation of the held build with a unique in a slot (and its figures), the build put back as it was.
-- Returns the damage figure and TotalEHP. `make` (optional) is a function that makes the item instead of U.make(dbItem), and
-- `read` (optional) is called with the main output while the item is worn; its answer is the third return value.
function U.fullWith(slotName, dbItem, make, read)
  local control = build.itemsTab.slots[slotName]
  local old = control.selItemId
  local item = make and make() or U.make(dbItem)
  build.itemsTab:AddItem(item, true)
  control:SetSelItemId(item.id)
  local ok, err = pcall(recalculate)
  local figure, ehp, extra
  if ok then
    figure, ehp = report.figure(build.calcsTab.mainOutput), tonumber(build.calcsTab.mainOutput.TotalEHP) or 0
    if read then ok, err = pcall(function() extra = read(build.calcsTab.mainOutput) end) end
  end
  control:SetSelItemId(old)
  build.itemsTab:DeleteItem(item, true)
  recalculate()
  if not ok then error(err, 0) end
  return figure, ehp, extra
end

local function uniqueRequestSlots(req)
  local wanted = {}
  if req.slots == nil then
    for _, slot in ipairs(UNIQUE_SLOTS) do wanted[slot] = true end
    return wanted
  end
  if type(req.slots) ~= "table" then error("slots must be a list of place names", 0) end
  local known = {}
  for _, slot in ipairs(UNIQUE_SLOTS) do known[slot] = true end
  for _, slot in ipairs(req.slots) do
    if not known[slot] then error("unknown place: " .. tostring(slot), 0) end
    wanted[slot] = true
  end
  return wanted
end

local function uniqueCount(value, what)
  if value == nil then return nil end
  if type(value) ~= "number" or value < 0 or value ~= math.floor(value) then error(what .. " must be a whole number from 0", 0) end
  return value
end

-- {"slots":["Helmet",...]} (absent: all places) -> how many unique items fit each place in the build as it stands, without
-- calculating anything: {"total":n,"slots":[{"slot","count"}],"skipped":{"unreleased","race","classRestricted"}}.
function engine_api.listUniques(text)
  checkHealthy()
  json = json or require("dkjson")
  local req = (text ~= nil and text ~= "") and assert(json.decode(text)) or {}
  local wanted = uniqueRequestSlots(req)
  local candidates, skipped = uniqueCandidates(wanted)
  local total, rows = 0, {}
  for _, slot in ipairs(UNIQUE_SLOTS) do
    if wanted[slot] then
      rows[#rows + 1] = O("slot", slot, "count", #candidates[slot])
      total = total + #candidates[slot]
    end
  end
  return jsonText(O("total", total, "slots", rows,
    "skipped", O("unreleased", skipped.unreleased, "race", skipped.race, "classRestricted", skipped.classRestricted)))
end

-- The place a candidate of `slot` is measured in: a ring goes to Ring 2 when Ring 1 holds a unique (the place the fit puts it in),
-- so that it replaces what Ring 2 holds and not the unique of Ring 1.
local function measureSlot(slot)
  if slot ~= "Ring 1" then return slot end
  local control = build.itemsTab.slots["Ring 1"]
  local held = control and build.itemsTab.items[control.selItemId]
  return (held and held.rarity == "UNIQUE") and "Ring 2" or slot
end

-- {"slots":[...]?, "offset":n?, "limit":n?} -> the unique items of the places, in the order listUniques counts them (the places
-- in their order, each by name), from `offset` (default 0) at most `limit` of them (default all), each put in its place in the
-- build as it stands and calculated on PoB2's misc calculator: the damage figure and TotalEHP against the build as it is, as the
-- ratio minus one. Ranges at the middle, the variant PoB2 chooses, nothing else changed. The build is left unchanged.
-- Answer: {"total","offset","limit","candidates":[{name, base, slot, levelRequirement, damageChange, survivalChange,
-- unmetAttributes:[{attribute, required, have}], notCalculated:[text], grantsSkill, costsSurvival, league, variant}]}, by place,
-- then damageChange descending, then name. `grantsSkill` is the first skill the unique grants that the item held in the place does
-- not (from its own lines or its base); the misc calculator leaves what a granted skill does out, so such a candidate is
-- measured by a full calculation instead (the item put on, calculated, taken off, against the held build's full numbers): its
-- numbers are those of wearing it. `costsSurvival` is a negative survivalChange.
function engine_api.rankUniques(text)
  checkHealthy()
  json = json or require("dkjson")
  local req = (text ~= nil and text ~= "") and assert(json.decode(text)) or {}
  local wanted = uniqueRequestSlots(req)
  local offset, limit = uniqueCount(req.offset, "offset") or 0, uniqueCount(req.limit, "limit")
  local candidates = uniqueCandidates(wanted)
  local flat = {}
  for _, slot in ipairs(UNIQUE_SLOTS) do
    for _, item in ipairs(candidates[slot]) do flat[#flat + 1] = { slot = slot, item = item } end
  end
  local last = limit and math.min(#flat, offset + limit) or #flat
  recalculate()
  -- the numbers of the held build on the full calculation: a candidate that grants a skill is measured by one (the misc
  -- calculator leaves what a granted skill does out), against this base
  local fullFigure0, fullEhp0 = report.figure(build.calcsTab.mainOutput), tonumber(build.calcsTab.mainOutput.TotalEHP) or 0
  local results, pending = {}, {}
  withCalcsView(function()
    local calcFunc = calculator()
    local base = calcFunc({}, false)
    local figure0, ehp0 = report.figure(base), tonumber(base.TotalEHP) or 0
    local heldGrantsOf = {}
    for i = offset + 1, last do
      local entry = flat[i]
      local item = entry.item
      local target = measureSlot(entry.slot)
      local o = calcFunc({ repSlotName = target, repItem = item }, false)
      local damage, survival = gainOf(report.figure(o), figure0), gainOf(tonumber(o.TotalEHP) or 0, ehp0)
      local unmet = {}
      for _, a in ipairs(ATTRIBUTE_ORDER) do
        local required = item.requirements[a] or 0
        local have = tonumber(o[a:sub(1, 1):upper() .. a:sub(2)]) or 0
        if required > have then unmet[#unmet + 1] = O("attribute", a, "required", required, "have", have) end
      end
      local lines, grants = uniqueLines(item)
      local heldGrants = heldGrantsOf[target]
      if not heldGrants then
        heldGrants = {}
        local control = build.itemsTab.slots[target]
        local current = control and build.itemsTab.items[control.selItemId]
        if current then
          for _, name in ipairs(select(2, uniqueLines(current))) do heldGrants[name] = true end
        end
        heldGrantsOf[target] = heldGrants
      end
      local newGrant
      for _, name in ipairs(grants) do
        if not heldGrants[name] then newGrant = name break end
      end
      pending[#pending + 1] = { entry = entry, target = target, item = item, damage = damage, survival = survival, unmet = unmet, lines = lines,
        newGrant = newGrant }
    end
  end)
  for _, p in ipairs(pending) do
    if p.newGrant then
      local figure, ehp = U.fullWith(p.target, p.item)
      p.damage, p.survival = gainOf(figure, fullFigure0), gainOf(ehp, fullEhp0)
    end
    local item, slot = p.item, p.entry.slot
    local variantName = item.variantList and item.variantList[item.variant]
    results[#results + 1] = { slot = slot, damage = p.damage, name = item.name, row = O(
      "name", item.name, "base", item.baseName, "slot", slot, "levelRequirement", U.levelRequirement(item),
      "damageChange", p.damage, "survivalChange", p.survival, "unmetAttributes", p.unmet, "notCalculated", p.lines,
      "grantsSkill", p.newGrant or NULL, "costsSurvival", p.survival < 0, "league", item.league or NULL,
      "variant", type(variantName) == "string" and variantName or NULL) }
  end
  local order = {}
  for i, slot in ipairs(UNIQUE_SLOTS) do order[slot] = i end
  table.sort(results, function(a, b)
    if a.slot ~= b.slot then return order[a.slot] < order[b.slot] end
    if a.damage ~= b.damage then return a.damage > b.damage end
    return a.name < b.name
  end)
  local rows = {}
  for i, r in ipairs(results) do rows[i] = r.row end
  return jsonText(O("total", #flat, "offset", offset, "limit", limit or #flat - offset, "candidates", rows))
end

-- {"candidates":[{slot, name}], "tier":"typical"?} -> for each candidate the build as held with that unique item worn and the
-- other pieces taking over its resistances: the item (as rankUniques measures it) goes in its slot, the cap suffix step runs on
-- the planner's own rare pieces of the other slots (their mods are read from the items; `tier` is the gear tier they were made
-- at, default typical), the build is calculated in full and the damage figure and TotalEHP read; then the build is put back
-- exactly (the same items in the same slots, the items that were made for the measurement deleted). Answer: {"candidates":
-- [{slot, name, damageChange, survivalChange, resistances: [{element, resist, cap, atCap}]}]} in the order of the request, the
-- changes as a ratio minus one against the build as held. A candidate must be one rankUniques lists for the build as held (Ring 2
-- takes the rings); a character below the item's level requirement is measured all the same.
-- The held build's other pieces are not chosen again, only the cap step is run, so the numbers are a little below what a fit with
-- the unique as an input gives (which also chooses the mods of the other pieces around the unique).
local WORN_CAP_ROUNDS = 8
function engine_api.measureWorn(text)
  collectorPause()
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  if type(req.candidates) ~= "table" then error("candidates must be a list of {slot, name}", 0) end
  local tierName = req.tier == nil and "typical" or req.tier
  local tier = type(tierName) == "string" and GEAR_TIERS[tierName]
  if not tier then error('tier must be "starter", "typical" or "strong": ' .. tostring(req.tier), 0) end
  local fits = uniqueCandidates(uniqueRequestSlots({}))
  local byKey = {}
  for slot, list in pairs(fits) do
    for _, item in ipairs(list) do byKey[slot .. "|" .. item.name] = item end
  end
  local wanted = {}
  for _, c in ipairs(req.candidates) do
    if type(c) ~= "table" or type(c.slot) ~= "string" or type(c.name) ~= "string" then error("every candidate needs a slot and a name", 0) end
    local item = byKey[(c.slot == "Ring 2" and "Ring 1" or c.slot) .. "|" .. c.name]
    if not item then error(c.name .. " is no candidate for " .. c.slot .. " of this build", 0) end
    wanted[#wanted + 1] = { slot = c.slot, name = c.name, item = item }
  end
  recalculate()
  local slots = build.itemsTab.slots
  local group = build.skillsTab.socketGroupList[build.mainSocketGroup or 1]
  local first = group and group.gemList[1]
  local gem = first and data.gems[first.gemId]
  local skillTags = gem and gem.tags or {}
  local level = build.characterLevel
  local main = build.calcsTab.mainOutput
  local figure0, ehp0 = report.figure(main), tonumber(main.TotalEHP) or 0
  -- the planner's own rare pieces the cap step may change, with the entries their mods are made of
  local pieces = {}
  for _, slotName in ipairs(CAP_SUFFIX_ORDER) do
    local control = slots[slotName]
    local item = control and build.itemsTab.items[control.selItemId]
    if item and item.crafted and item.title == "Gear " .. slotName and item.affixes and data.itemBases[baseKeyOf(item)] then
      local parts = rareParts(slotName, baseKeyOf(item), level, skillTags, tier, nil)
      local picks = {}
      for _, list in ipairs({ item.prefixes or {}, item.suffixes or {} }) do
        for _, affix in ipairs(list) do
          local mod = affix.modId ~= "None" and item.affixes[affix.modId]
          if mod then picks[#picks + 1] = { id = affix.modId, kind = mod.type, group = mod.group, why = "held" } end
        end
      end
      local runes = {}
      for _, name in ipairs(item.runes or {}) do if name ~= "None" then runes[#runes + 1] = name end end
      if (item.itemSocketCount or 0) > 0 then parts.socketed = { count = item.itemSocketCount, runes = runes } end
      pieces[slotName] = { slot = slotName, base = baseKeyOf(item), item = item, picks = picks, parts = parts, originalId = item.id }
    end
  end
  local out = {}
  for i, c in ipairs(wanted) do
    local target = measureSlot(c.slot)
    local control = slots[target]
    local oldId = control.selItemId
    local temp, touched, list = {}, {}, {}
    for _, slotName in ipairs(CAP_SUFFIX_ORDER) do
      local p = pieces[slotName]
      if p and slotName ~= target then
        p.item, p.picks = build.itemsTab.items[p.originalId], copyList(p.picks0 or p.picks)
        p.picks0 = p.picks0 or copyList(p.picks)
        list[#list + 1] = p
      end
    end
    local figure, ehp, resistances
    local ok, err = pcall(function()
      temp[#temp + 1] = U.put(target, c.item)
      recalculate()
      local function swap(piece, picks)
        local made = assembleRare(piece.slot, piece.base, picks, tier.range, piece.parts.socketed)
        build.itemsTab:AddItem(made, true)
        slots[piece.slot]:SetSelItemId(made.id)
        temp[#temp + 1] = made
        touched[piece.slot] = true
        piece.item, piece.picks = made, picks
      end
      -- one swap fixes what one suffix can; a piece lost with its resistances needs several, so the step is repeated while it
      -- keeps something (each round puts one more resistance suffix on pieces that do not carry that element yet)
      for _ = 1, WORN_CAP_ROUNDS do
        local kept = capSuffixes(list, tier, swap, true)
        if #kept == 0 then break end
      end
      recalculate()
      figure, ehp = report.figure(build.calcsTab.mainOutput), tonumber(build.calcsTab.mainOutput.TotalEHP) or 0
      resistances = gearCheckJson()
    end)
    -- the build as it was: the same items in the same slots, what was made for this candidate deleted
    control:SetSelItemId(oldId)
    for slotName in pairs(touched) do slots[slotName]:SetSelItemId(pieces[slotName].originalId) end
    for _, made in ipairs(temp) do build.itemsTab:DeleteItem(made, true) end
    recalculate()
    if not ok then error(err, 0) end
    out[i] = string.format('{"slot":%s,"name":%s,"damageChange":%s,"survivalChange":%s,"resistances":%s}', jstr(c.slot), jstr(c.name),
      jnum(gainOf(figure, figure0)), jnum(gainOf(ehp, ehp0)), resistances)
  end
  return '{"candidates":[' .. table.concat(out, ",") .. "]}"
end

-- ---- an item the player pastes: checkItem ----

local ITEM_TEXT_MAX = 10000
-- The places a pasted item is tried in, in this order (never a loop over itemsTab.slots: that holds swap, jewel and flask places).
local CHECK_SLOTS = { "Helmet", "Body Armour", "Gloves", "Boots", "Amulet", "Ring 1", "Ring 2", "Belt", "Weapon 1", "Weapon 2" }
local NO_PLACE = "This build has no place for this item."

-- The item as the game's text says it, read by PoB2 (no rarity and no quality given: the text decides); nil when it fails.
local function parsePasted(text)
  local ok, item = pcall(function() return new("Item"):Item(text) end)
  if ok and type(item) == "table" then return item end
end

-- Whether the item held in Weapon 2 stays when `w1type` (a base type) goes into Weapon 1 on a two-handed shape: PoB2's own
-- exceptions (CalcSetup's allowQuiver, allowLordOfTheWilds, allowInstrumentsOfPower, allowGiantsBlood, with the flags read from
-- the main calculation's modDB as IsItemValidForSlot does).
local function offhandStays(w1type, w2)
  local modDB = build.calcsTab.mainEnv and build.calcsTab.mainEnv.modDB
  local function flag(name) return modDB and modDB:Flag(nil, name) or false end
  local w2type = w2.base.type
  if w1type == "Bow" then return w2type == "Quiver" end
  if w1type == "Talisman" and flag("LordOfTheWilds") and w2type == "Sceptre" and w2.rarity ~= "UNIQUE" and w2.rarity ~= "RELIC" then return true end
  if w1type == "Staff" and flag("InstrumentsOfPower") and w2type == "Focus" then return true end
  if flag("GiantsBlood") and w2.type ~= "Quiver"
    and (w1type == "Two Hand Sword" or w1type == "Two Hand Axe" or w1type == "Two Hand Mace") then return true end
  return false
end

-- The skill groups put back in the order they had, by identity; a granted group the calculation dropped and made again (when the
-- item was taken off and put back) takes the place of its old self. The main group and the Calcs tab's group follow.
local function restoreGroups(saved, main, calcs)
  local list = build.skillsTab.socketGroupList
  local now = {}
  for _, g in ipairs(list) do now[g] = true end
  local savedSet = {}
  for _, g in ipairs(saved) do savedSet[g] = true end
  local fresh = {}
  for _, g in ipairs(list) do if not savedSet[g] then fresh[#fresh + 1] = g end end
  local map = {}
  local function first(g) return g.gemList and g.gemList[1] and g.gemList[1].skillId end
  for _, g in ipairs(saved) do
    if now[g] then
      map[g] = g
    else
      for i, f in ipairs(fresh) do
        if f.source == g.source and f.slot == g.slot and first(f) == first(g) then map[g] = f table.remove(fresh, i) break end
      end
    end
  end
  local order = {}
  for _, g in ipairs(saved) do if map[g] then order[#order + 1] = map[g] end end
  for _, f in ipairs(fresh) do order[#order + 1] = f end
  if #order ~= #list then return end
  for i, g in ipairs(order) do list[i] = g end
  local function indexOf(g) for i, x in ipairs(list) do if x == g then return i end end end
  if main and map[main] then build.mainSocketGroup = indexOf(map[main]) end
  if calcs and map[calcs] then build.calcsTab.input.skill_number = indexOf(map[calcs]) end
end

local function resistancesText(list)
  local out = {}
  for i, r in ipairs(list) do
    out[i] = string.format('{"element":%s,"total":%s,"cap":%s}', jstr(r.element), jnum(r.total), jnum(r.cap))
  end
  return "[" .. table.concat(out, ",") .. "]"
end

-- {"text": the item, "slot": one place?} -> what the item does for the build in each place it fits (or in `slot` only): the
-- numbers of the build as it is and with the item in that place instead of what is there. The build is left unchanged.
-- Answer: {"item":{name,base,rarity},"ownItems":bool,"slots":[{slot, replaces:{name,assumed}|null, before, after,
-- resistancesBefore, resistancesAfter, levelRequirement, characterLevel, unmetAttributes, notCalculated, grantsSkill,
-- twoHandedOffhand}]}, by damage change descending, then the fixed list of places.
function engine_api.checkItem(text)
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  local raw = type(req.text) == "string" and req.text or ""
  if raw:match("^%s*$") then error("Paste the text of an item first.", 0) end
  if #raw > ITEM_TEXT_MAX then error("This text is too long for one item.", 0) end
  local NOT_KNOWN = "Path of Building 2 does not recognise this item. Copy it in the game with Ctrl+C (with the game set to English) and paste the whole text."
  local probe = parsePasted(raw)
  if not probe or not probe.base then error(NOT_KNOWN, 0) end
  for line in (raw .. "\n"):gmatch("([^\n]*)\n") do
    if line:gsub("^%s+", ""):gsub("%s+$", "") == "Unidentified" then
      error("Identify this item first: an unidentified item has no lines to measure.", 0)
    end
  end
  if probe.base.flask or probe.base.charm or probe.type == "Jewel" or probe.type == "Flask" then
    error("Flasks, charms and jewels cannot be checked yet.", 0)
  end
  local wanted = {}
  local places = {}
  if req.slot ~= nil then
    local known = false
    for _, slot in ipairs(CHECK_SLOTS) do if slot == req.slot then known = true end end
    if not known then error(NO_PLACE, 0) end
    wanted[req.slot] = true
  end
  for _, slot in ipairs(CHECK_SLOTS) do
    if (req.slot == nil or wanted[slot]) and build.itemsTab:IsItemValidForSlot(probe, slot) then places[#places + 1] = slot end
  end
  if #places == 0 then error(NO_PLACE, 0) end

  local slots = build.itemsTab.slots
  local function held(slot)
    local control = slots[slot]
    return control and build.itemsTab.items[control.selItemId]
  end
  -- the hand shape comes from the base's tags; PoB2's misc calculator reads it from weaponTypeInfo instead (a type missing
  -- there counts as two-handed), and where the two disagree the measurement runs on the full path
  local tagTwoHanded = probe.base.tags and probe.base.tags.twohand and true or false
  local twoHanded = tagTwoHanded
  local miscTwoHanded = not (data.weaponTypeInfo[probe.base.type] or {}).oneHand
  local _, newGrants = uniqueLines(probe)
  local results, order = {}, {}
  for i, slot in ipairs(CHECK_SLOTS) do order[slot] = i end
  recalculate()
  local fullStats = report.json(build.calcsTab.mainOutput, report.stats)
  local fullFigure0, fullEhp0 = report.figure(build.calcsTab.mainOutput), tonumber(build.calcsTab.mainOutput.TotalEHP) or 0
  local fullResistances = resistanceState()
  local pending = {}
  withCalcsView(function()
    local calcFunc = calculator()
    local base = calcFunc({}, false)
    local baseStats, baseResistances = report.json(base, report.stats), resistanceState(base)
    local figure0, ehp0 = report.figure(base), tonumber(base.TotalEHP) or 0
    for _, slot in ipairs(places) do
      local item = parsePasted(raw)
      local current = held(slot)
      local heldGrants = {}
      if current then for _, name in ipairs(select(2, uniqueLines(current))) do heldGrants[name] = true end end
      local grants
      for _, name in ipairs(newGrants) do
        if not heldGrants[name] then grants = name break end
      end
      local newSet = {}
      for _, name in ipairs(newGrants) do newSet[name] = true end
      local lost = false
      for name in pairs(heldGrants) do if not newSet[name] then lost = true end end
      local w2 = held("Weapon 2")
      -- a two-handed weapon takes the off-hand off unless PoB2 allows the pair; a quiver needs a bow
      local quiverOff = slot == "Weapon 1" and w2 ~= nil and w2.base.type == "Quiver" and probe.base.type ~= "Bow"
      local offhand = slot == "Weapon 1" and w2 ~= nil and (quiverOff or (twoHanded and not offhandStays(probe.base.type, w2)))
      local p = { slot = slot, item = item, current = current, grants = grants, offhand = offhand, quiverOff = quiverOff }
      -- the misc calculator does not rebuild the skill groups: a skill the held item grants stays in its numbers, also when
      -- the off-hand that grants it comes off
      local offhandGrants = false
      if offhand then offhandGrants = #select(2, uniqueLines(w2)) > 0 end
      p.full = grants ~= nil or lost or offhandGrants or quiverOff
        or (slot == "Weapon 1" and w2 ~= nil and miscTwoHanded ~= tagTwoHanded)
      if not p.full then
        local o = calcFunc({ repSlotName = slot, repItem = item }, false)
        p.before, p.beforeResistances = baseStats, baseResistances
        p.after, p.afterResistances = report.json(o, report.stats), resistanceState(o)
        p.o = o
        p.figure, p.figure0, p.ehp, p.ehp0 = report.figure(o), figure0, tonumber(o.TotalEHP) or 0, ehp0
      end
      pending[#pending + 1] = p
    end
  end)
  -- what the item asks for, read from the calculation that had it
  local function requirementsOf(item, slot, o)
    local unmet = {}
    for _, a in ipairs(ATTRIBUTE_ORDER) do
      local required = tonumber(o[a:sub(1, 1):upper() .. a:sub(2) .. "RequirementsOn" .. slot])
        or item.requirements[a .. "Mod"] or item.requirements[a] or 0
      local have = tonumber(o[a:sub(1, 1):upper() .. a:sub(2)]) or 0
      if required > have then unmet[#unmet + 1] = string.format('{"attribute":%s,"required":%s,"have":%s}', jstr(a), jnum(required), jnum(have)) end
    end
    return unmet
  end
  local fullPending = {}
  local savedGroups = {}
  for i, g in ipairs(build.skillsTab.socketGroupList) do savedGroups[i] = g end
  local savedMain, savedCalcs = savedGroups[build.mainSocketGroup], savedGroups[build.calcsTab.input.skill_number]
  local anyFull = false
  for _, p in ipairs(pending) do
    if p.full then
      anyFull = true
      local w2control, w2id = slots["Weapon 2"], slots["Weapon 2"].selItemId
      if p.offhand then w2control:SetSelItemId(0) end
      local ok, err = pcall(function()
        local figure, ehp, extra = U.fullWith(p.slot, nil, function() return parsePasted(raw) end, function(o)
          return { stats = report.json(o, report.stats), resistances = resistanceState(o), unmet = requirementsOf(p.item, p.slot, o) }
        end)
        p.figure, p.ehp, p.after, p.afterResistances, p.unmet = figure, ehp, extra.stats, extra.resistances, extra.unmet
      end)
      if p.offhand then w2control:SetSelItemId(w2id) end
      if not ok then
        -- the same order as below: the held items' granted groups come back with the first calculation
        recalculate()
        restoreGroups(savedGroups, savedMain, savedCalcs)
        recalculate()
        error(err, 0)
      end
      p.before, p.beforeResistances, p.figure0, p.ehp0 = fullStats, fullResistances, fullFigure0, fullEhp0
    else
      p.unmet = requirementsOf(p.item, p.slot, p.o)
    end
    fullPending[#fullPending + 1] = p
  end
  recalculate()
  -- only a full calculation can have moved a granted group; the misc calculator leaves the list alone
  if anyFull then
    restoreGroups(savedGroups, savedMain, savedCalcs)
    recalculate()
  end
  for _, p in ipairs(fullPending) do
    local lines, grants = uniqueLines(p.item)
    local current = p.current
    local replaces = "null"
    if current then
      replaces = string.format('{"name":%s,"assumed":%s}', jstr(current.title or current.name or p.slot),
        tostring(current.crafted == true and current.title == "Gear " .. p.slot))
    end
    results[#results + 1] = { slot = p.slot, damage = gainOf(p.figure, p.figure0), row = string.format(
      '{"slot":%s,"replaces":%s,"before":%s,"after":%s,"resistancesBefore":%s,"resistancesAfter":%s,"levelRequirement":%s,'
        .. '"characterLevel":%s,"unmetAttributes":[%s],"notCalculated":%s,"grantsSkill":%s,"twoHandedOffhand":%s,"quiverOff":%s}',
      jstr(p.slot), replaces, p.before, p.after, resistancesText(p.beforeResistances), resistancesText(p.afterResistances),
      jnum(U.levelRequirement(p.item)), jnum(build.characterLevel or 0), table.concat(p.unmet, ","), jlist(lines),
      p.grants and jstr(p.grants) or "null", tostring(p.offhand and not p.quiverOff), tostring(p.quiverOff)) }
  end
  table.sort(results, function(a, b)
    if a.damage ~= b.damage then return a.damage > b.damage end
    return order[a.slot] < order[b.slot]
  end)
  local rows = {}
  for i, r in ipairs(results) do rows[i] = r.row end
  return string.format('{"item":{"name":%s,"base":%s,"rarity":%s},"ownItems":%s,"slots":[%s]}',
    jstr(probe.title or probe.name or ""), jstr(probe.baseName or ""), jstr(probe.rarity or ""), tostring(not plannerGear()),
    table.concat(rows, ","))
end

-- ---- the build as a file for the game's build planner ----

-- The .build file (JSON) of the active tree, skill set and item set, made by PoB2's own exporter, and the file name PoB2
-- suggests for it (without a directory). Nothing is calculated and the build stays as it is.
-- The optional text is the name of the build in the file; without it the file is named after the ascendancy (or the class).
function engine_api.exportGameFile(text)
  local exporter = require("Modules.BuildExportPoE2")
  local spec = build.spec
  local name = text and text ~= "" and text or nil
  if not name then
    local ascendancy = spec.curAscendClassName
    name = ((ascendancy and ascendancy ~= "None" and ascendancy) or spec.curClassName or "Path of Exile 2") .. " build"
  end
  local selection = {
    specIndex = build.treeTab.activeSpec,
    skillSetId = build.skillsTab.activeSkillSetId,
    itemSetId = build.itemsTab.activeItemSetId,
  }
  local json, err = exporter.Export(build, { name = name }, selection)
  if not json then error(err or "The export failed", 0) end
  local fileName = exporter.BuildPath(name, spec.treeVersion, "")
  return '{"json":' .. jstr(json) .. ',"fileName":' .. jstr(fileName) .. "}"
end
