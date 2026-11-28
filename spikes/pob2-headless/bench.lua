-- Run from inside <clone>/src (cwd), e.g. luajit /spike/bench.lua
-- env: MODE=gen|bench  ITER=50  XML=/spike/sample-build.xml
local ffi = require("ffi")
ffi.cdef[[ typedef struct { long tv_sec; long tv_nsec; } ts_t; int clock_gettime(int, ts_t*); ]]
local ts = ffi.new("ts_t")
local function wall() ffi.C.clock_gettime(1, ts) return tonumber(ts.tv_sec)*1000 + tonumber(ts.tv_nsec)/1e6 end
local function cpu() return os.clock()*1000 end
local function rss()
  local t = {}
  for l in io.lines("/proc/self/status") do
    local k, v = l:match("^(VmRSS):%s+(%d+)"); if k then t.rss = tonumber(v) end
    k, v = l:match("^(VmHWM):%s+(%d+)"); if k then t.hwm = tonumber(v) end
  end
  return t
end
local MODE = os.getenv("MODE") or "bench"
local ITER = tonumber(os.getenv("ITER") or "50")
local XML = os.getenv("XML") or "/spike/sample-build.xml"

package.path = "../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
local w0, c0 = wall(), cpu()
dofile("HeadlessWrapper.lua")
local startW, startC = wall()-w0, cpu()-c0
local m0 = rss()
local function recalculate() build.buildFlag = true; runCallback("OnFrame") end

if MODE == "gen" then
  newBuild()
  local spec = build.spec
  for i = 1, 8 do
    local pick
    for id, node in pairs(spec.nodes) do
      if not node.alloc and node.path and node.pathDist == 1 and not node.ascendancyName
         and node.type ~= "Mastery" and not node.isMultipleChoiceOption and node.type ~= "ClassStart" then
        if not pick or id < pick.id then pick = node end
      end
    end
    if not pick then break end
    spec:AllocNode(pick)
  end
  recalculate()
  local f = assert(io.open(XML, "w")); f:write(build:SaveDB("bench")); f:close()
  local n = 0; for _ in pairs(spec.allocNodes) do n = n + 1 end
  print("GEN allocNodes="..n)
  return
end


local function candidates()
  local list = {}
  for id, node in pairs(build.spec.nodes) do
    if not node.alloc and node.path and node.pathDist == 1 and not node.ascendancyName
       and node.type ~= "Mastery" and not node.isMultipleChoiceOption and node.type ~= "ClassStart" then
      list[#list+1] = node
    end
  end
  table.sort(list, function(a, b) return a.id < b.id end)
  return list
end
local function dmg() local o = build.calcsTab.mainOutput; return o and (o.TotalDPS or o.CombinedDPS or o.FullDPS) or 0 end
local function median(v) table.sort(v); return v[math.ceil(#v/2)], v[#v] end

if MODE == "genreal" then
  XML = os.getenv("XML") or "/spike/sample-build-realistic.xml"
  newBuild()
  local spec = build.spec
  -- ~100 nodes: walk outward from the class start, always the lowest-id adjacent node
  local target = 100
  local n = 0
  while n < target do
    local c = candidates(); if #c == 0 then break end
    spec:AllocNode(c[1])
    n = 0; for _ in pairs(spec.allocNodes) do n = n + 1 end
  end
  -- skill: Fireball + 5 supports, pasted like spec/System/TestFullDPSCache_spec.lua
  build.skillsTab:PasteSocketGroup("Fireball 20/0  1\nControlled Destruction 5/0  1\nElemental Focus 5/0  1\nFire Penetration I 5/0  1\nRapid Casting I 5/0  1\nConcentrated Area 5/0  1")
  runCallback("OnFrame")
  local items = {
    "Rarity: RARE\nBench Staff\nGelid Staff\nImplicits: 0\nAdds 20 to 40 Fire Damage\n30% increased Fire Damage\n+40 to maximum Life",
    "Rarity: RARE\nBench Helm\nSoldier Greathelm\nImplicits: 0\n+60 to maximum Life\n+20 to Intelligence",
    "Rarity: RARE\nBench Chest\nIron Cuirass\nImplicits: 0\n+80 to maximum Life\n+30% to Fire Resistance",
    "Rarity: RARE\nBench Gloves\nRiveted Mitts\nImplicits: 0\n+50 to maximum Life\n+20% to Fire Resistance",
    "Rarity: RARE\nBench Boots\nIron Greaves\nImplicits: 0\n+50 to maximum Life\n10% increased Movement Speed",
    "Rarity: RARE\nBench Ring\nIron Ring\nImplicits: 0\n+30 to maximum Life\nAdds 3 to 6 Fire Damage to Attacks",
  }
  for _, t in ipairs(items) do
    local item = new("Item"):Item(t)
    build.itemsTab:AddItem(item, true)
    build.itemsTab:EquipItemInSet(item, build.itemsTab.activeItemSetId)
  end
  local g = build.skillsTab.socketGroupList[1]
  g.mainActiveSkill = 1; build.mainSocketGroup = 1
  recalculate()
  local nn = 0; for _ in pairs(spec.allocNodes) do nn = nn + 1 end
  local gems = 0; for _, grp in ipairs(build.skillsTab.socketGroupList) do gems = gems + #grp.gemList end
  local eq = 0; for name, slot in pairs(build.itemsTab.slots) do if slot.selItemId and slot.selItemId > 0 then eq = eq + 1 end end
  local f = assert(io.open(XML, "w")); f:write(build:SaveDB("bench")); f:close()
  print(string.format("GENREAL nodes=%d gems=%d equippedItems=%d dmg=%s", nn, gems, eq, tostring(dmg())))
  return
end

if MODE == "diag" then
  -- Does a recalculation react to an allocated node at all? Print which outputs move per candidate.
  local f = assert(io.open(os.getenv("XML") or "/spike/sample-build-realistic.xml", "r")); local xml = f:read("*a"); f:close()
  loadBuildFromXML(xml, "bench"); recalculate()
  local keys = { "TotalDPS", "AverageDamage", "Life", "Mana", "EnergyShield", "Str", "Dex", "Int", "Armour", "Evasion", "Spirit", "Speed", "CritChance" }
  local function snap() local o, s = build.calcsTab.mainOutput, {}; for _, k in ipairs(keys) do s[k] = o[k] end; return s end
  local base = snap()
  local parts = {}; for _, k in ipairs(keys) do parts[#parts+1] = k .. "=" .. tostring(base[k]) end
  print("DIAG base " .. table.concat(parts, " "))
  local cands = candidates()
  local moved, total = 0, 0
  for i = 1, math.min(ITER, #cands) do
    local node = cands[i]
    build.spec:AllocNode(node)
    local isAlloc = build.spec.allocNodes[node.id] ~= nil
    recalculate()
    local s, diff = snap(), {}
    for _, k in ipairs(keys) do
      if s[k] ~= base[k] then diff[#diff+1] = string.format("%s %s->%s", k, tostring(base[k]), tostring(s[k])) end
    end
    build.spec:DeallocNode(node); recalculate()
    total = total + 1; if #diff > 0 then moved = moved + 1 end
    print(string.format("DIAG node=%s type=%s alloc=%s stats=[%s] changed=[%s]", tostring(node.dn), tostring(node.type), tostring(isAlloc),
      table.concat(node.sd or {}, " | "), table.concat(diff, "; ")))
  end
  print(string.format("DIAG moved=%d/%d", moved, total))
  return
end

if MODE == "real" then
  local f = assert(io.open(os.getenv("XML") or "/spike/sample-build-realistic.xml", "r")); local xml = f:read("*a"); f:close()
  loadBuildFromXML(xml, "bench"); recalculate()
  local nn = 0; for _ in pairs(build.spec.allocNodes) do nn = nn + 1 end
  local gems = 0; for _, grp in ipairs(build.skillsTab.socketGroupList) do gems = gems + #grp.gemList end
  local eq = 0; for _, slot in pairs(build.itemsTab.slots) do if slot.selItemId and slot.selItemId > 0 then eq = eq + 1 end end
  print(string.format("RES build nodes=%d gems=%d equippedItems=%d dmg=%.2f", nn, gems, eq, dmg()))
  assert(dmg() > 0, "damage is zero")
  local cands = candidates()
  local function inner(i)
    local node = cands[(i - 1) % #cands + 1]
    local w, c = wall(), cpu()
    build.spec:AllocNode(node)
    recalculate()
    local d = dmg()
    build.spec:DeallocNode(node)
    return wall() - w, cpu() - c, d
  end
  for i = 1, 5 do recalculate() end
  for i = 1, 5 do inner(i) end
  local R, I, D = {}, {}, {}
  for i = 1, ITER do
    local w = wall(); recalculate(); R[i] = wall() - w
    local wi, _, d = inner(i); I[i] = wi; D[i] = d
  end
  local base = dmg()
  local rm, rx = median(R); local im, ix = median(I)
  print(string.format("RES recalc wall_med=%.2f wall_max=%.2f (n=%d, after 5 warm-up)", rm, rx, ITER))
  print(string.format("RES inner_loop wall_med=%.2f wall_max=%.2f (alloc+recalc+read+dealloc, n=%d, after 5 warm-up)", im, ix, ITER))
  recalculate(); print(string.format("RES dmg_after_loop=%.2f (restored base=%.2f)", dmg(), base))
  -- sanity: the recalculation must react to the allocated node, otherwise we time a no-op
  local dmin, dmax, changed = math.huge, -math.huge, 0
  for i = 1, ITER do
    if D[i] < dmin then dmin = D[i] end
    if D[i] > dmax then dmax = D[i] end
    if math.abs(D[i] - dmg()) > 1e-6 then changed = changed + 1 end
  end
  print(string.format("RES dmg_with_candidate min=%.2f max=%.2f changed=%d/%d candidates=%d", dmin, dmax, changed, ITER, #cands))
  -- memory over 500 iterations
  local r0 = rss().rss
  local r100, r500
  for i = 1, 500 do
    inner(i)
    if i == 100 then r100 = rss().rss end
  end
  r500 = rss().rss
  local lk = collectgarbage("count")
  collectgarbage(); collectgarbage()
  print(string.format("RES rss_kb start=%d after100=%d after500=%d after500_fullgc=%d", r0, r100, r500, rss().rss))
  return
end

local f = assert(io.open(XML, "r")); local xml = f:read("*a"); f:close()
local L, R, A = {}, {}, {}
for i = 1, ITER do
  local w, c = wall(), cpu()
  loadBuildFromXML(xml, "bench")
  L[i] = {wall()-w, cpu()-c}

  w, c = wall(), cpu()
  recalculate()
  R[i] = {wall()-w, cpu()-c}

  local pick
  for id, node in pairs(build.spec.nodes) do
    if not node.alloc and node.path and node.pathDist == 1 and not node.ascendancyName
       and node.type ~= "Mastery" and not node.isMultipleChoiceOption and node.type ~= "ClassStart" then
      if not pick or id < pick.id then pick = node end
    end
  end
  assert(pick, "no allocatable node")
  w, c = wall(), cpu()
  build.spec:AllocNode(pick)
  recalculate()
  A[i] = {wall()-w, cpu()-c}
end
local function stat(t, k)
  local v = {}; for i, x in ipairs(t) do v[i] = x[k] end
  table.sort(v); return v[math.ceil(#v/2)], v[#v]
end
local function emit(name, t)
  local mw, xw = stat(t, 1); local mc, xc = stat(t, 2)
  print(string.format("RES %s wall_med=%.2f wall_max=%.2f cpu_med=%.2f cpu_max=%.2f", name, mw, xw, mc, xc))
end
print(string.format("RES start wall=%.2f cpu=%.2f rss_kb=%d hwm_kb=%d luakb=%d", startW, startC, m0.rss, m0.hwm, collectgarbage("count")))
emit("load", L); emit("recalc", R); emit("alloc1", A)
local e = rss()
print(string.format("RES end rss_kb=%d hwm_kb=%d luakb=%d iter=%d", e.rss, e.hwm, collectgarbage("count"), ITER))
