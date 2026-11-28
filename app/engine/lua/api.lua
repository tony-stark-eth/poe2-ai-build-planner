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

local function recalculate()
  checkHealthy()
  build.buildFlag = true
  runCallback("OnFrame")
  checkHealthy()
end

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

local function skillGroups()
  local out = {}
  local calcs = build.calcsTab.calcs
  for i, group in ipairs(build.skillsTab.socketGroupList) do
    local skills = {}
    for _, active in ipairs(group.displaySkillList or {}) do
      local ok, name = pcall(calcs.getActiveSkillDisplayName, active)
      skills[#skills + 1] = ok and name or "?"
    end
    out[#out + 1] = string.format('{"index":%d,"label":%s,"enabled":%s,"skills":%s}', i,
      jstr(group.displayLabel or group.label or ""), group.enabled and "true" or "false", jlist(skills))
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

local function describe()
  local spec = build.spec
  return string.format(
    '{"className":%s,"ascendancyName":%s,"level":%d,"nodes":%s,"weaponSetNodes":%s,"attributeChoices":%s,"skillGroups":%s,"mainSkillGroup":%d,"stats":%s,"points":%s}',
    jstr(spec.curClassName), jstr(ascendancyName(spec)), build.characterLevel, jlist(allocatedNodes(spec)),
    (weaponSets(spec)), attributeChoices(spec), skillGroups(), build.mainSocketGroup or 1, stats(), points())
end

-- PoB2's own point count as "used,ascendancyUsed,weaponSet1,weaponSet2,extra,max" (for the tests and engine-ids):
-- the passive points PoB2 charges are used minus the smaller weapon set; the maximum is 99 + quest points + extra.
function engine_api.countPoints()
  local used, asc, _, _, w1, w2 = build.spec:CountAllocNodes()
  local extra = build.calcsTab.mainOutput.ExtraPoints or 0
  return string.format("%d,%d,%d,%d,%.17g,%.17g", used, asc, w1, w2, extra, 99 + build.maxWeaponSets + extra)
end

-- ---- commands ----

-- Loads a build from XML, calculates, and returns what the build holds: class, ascendancy, level, passive nodes (also
-- per weapon set), attribute choices, skill groups, the main skill group and the stats.
function engine_api.loadBuild(xml)
  checkHealthy()
  loadBuildFromXML(xml, "engine")
  recalculate()
  return describe()
end

local json -- dkjson, from PoB2's runtime

-- Replaces the passive tree: {className, ascendancyName, level, nodes, attributeChoices, weaponSetNodes?}. Items, skills
-- and configuration stay. Weapon-set points of nodes that are still in the list stay as they were, unless
-- weaponSetNodes ({"1":[ids],"2":[ids]}) says otherwise. A level turns the automatic level off.
-- Returns {"stats":...,"unknownNodes":[ids PoB2's tree does not have]}.
function engine_api.setTree(text)
  checkHealthy()
  json = json or require("dkjson")
  local req = assert(json.decode(text))
  local spec = build.spec
  local tree = spec.tree

  local classId = tree.classNameMap[req.className]
  if not classId then error("unknown class: " .. tostring(req.className), 0) end
  local ascendClassId = 0
  local ascendName = req.ascendancyName
  if ascendName and ascendName ~= "" and ascendName ~= "None" then
    ascendClassId = nil
    for id, ascend in pairs(tree.classes[classId].classes) do
      if id ~= 0 and ascend.name == ascendName then ascendClassId = id end
    end
    if not ascendClassId then error("unknown ascendancy: " .. tostring(ascendName), 0) end
  end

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
  for id, name in pairs(req.attributeChoices or {}) do choices[tonumber(id)] = name end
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
  return '{"stats":' .. stats() .. ',"unknownNodes":' .. jlist(unknown) .. ',"points":' .. points() .. "}"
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
  loadBuildFromXML(xml, "engine")
  recalculate()
  return report.lines(build.calcsTab.mainOutput)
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
