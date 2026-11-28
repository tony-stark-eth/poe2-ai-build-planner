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
    if not node then error("unknown node id in " .. what .. ": " .. tostring(id), 0) end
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

  -- completeness of the removal
  if #removeList > 0 then
    local before, after = {}, {}
    for id, node in pairs(allocated) do
      before[id] = node
      if not removeSet[node] then after[id] = node end
    end
    for _, node in ipairs(addBase) do after[node.id] = node end
    local reachedBefore, reachedAfter = reachedFrom(before), reachedFrom(after)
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
local function unsupported(addList, removeList)
  for _, list in ipairs({ addList, removeList }) do
    for _, node in ipairs(list) do
      local why = UNSUPPORTED[node.type]
      if why then return why end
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
-- with `node.depends`); an incomplete list is refused with the missing ids. Connectivity of the nodes added and the point
-- budget are not checked (setTree drops an added node that is not connected; here it counts). Added nodes sit in no weapon
-- set. Unknown ids, a node added that is allocated and a node removed that is not are errors.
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
  if build.spec.allocNodes[node.id] or node.modKey == "" or grantedPassives[node.id] or UNSUPPORTED[node.type] then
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
