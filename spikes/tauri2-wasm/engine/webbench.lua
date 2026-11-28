-- Browser/worker benchmark driver (same measurements as ../../pob2-headless/bench.lua `real`, n and warm-up configurable).
-- cwd must be <pob2>/src. Output lines "BENCH key=value" are parsed by the worker.
dofile("/engine/prelude.lua")
if wasm_setenv then wasm_setenv("CI", "true") end
local N = tonumber(arg and arg[1]) or tonumber(os.getenv("ITER") or "30")
local WARM = tonumber(arg and arg[2]) or tonumber(os.getenv("WARM") or "5")
local function emit(k, v) print("BENCH " .. k .. "=" .. tostring(v)) end
local function mb(x) return string.format("%.1f", x / 1048576) end
local function median(v) table.sort(v); return v[math.ceil(#v / 2)] end

package.path = "../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
local t0 = wasm_now()
dofile("HeadlessWrapper.lua")
emit("startup_ms", string.format("%.0f", wasm_now() - t0))
emit("heap_after_startup_mb", mb(wasm_heap()))
emit("lua_after_startup_mb", string.format("%.1f", collectgarbage("count") / 1024))

local function recalculate() build.buildFlag = true; runCallback("OnFrame") end
local function dmg() local o = build.calcsTab.mainOutput; return o and (o.TotalDPS or o.CombinedDPS or o.FullDPS) or 0 end
local f = assert(io.open("/spike/sample-build-realistic.xml", "r")); local xml = f:read("*a"); f:close()
local tl = wasm_now()
loadBuildFromXML(xml, "bench"); recalculate()
emit("load_build_ms", string.format("%.0f", wasm_now() - tl))
local o = build.calcsTab.mainOutput
emit("check", string.format("TotalDPS=%.2f AverageDamage=%.2f Life=%d Mana=%d EnergyShield=%d Evasion=%d Armour=%d Str=%d Dex=%d Int=%d",
  o.TotalDPS or 0, o.AverageDamage or 0, o.Life or 0, o.Mana or 0, o.EnergyShield or 0, o.Evasion or 0, o.Armour or 0, o.Str or 0, o.Dex or 0, o.Int or 0))

local cands = {}
for id, node in pairs(build.spec.nodes) do
  if not node.alloc and node.path and node.pathDist == 1 and not node.ascendancyName
     and node.type ~= "Mastery" and not node.isMultipleChoiceOption and node.type ~= "ClassStart" then cands[#cands + 1] = node end
end
table.sort(cands, function(a, b) return a.id < b.id end)
local function step(i)
  local node = cands[(i - 1) % #cands + 1]
  local w = wasm_now()
  build.spec:AllocNode(node); recalculate(); local d = dmg(); build.spec:DeallocNode(node)
  return wasm_now() - w
end
for i = 1, WARM do recalculate() end
for i = 1, WARM do step(i) end
local R, S = {}, {}
for i = 1, N do local w = wasm_now(); recalculate(); R[i] = wasm_now() - w; S[i] = step(i) end
emit("n", N)
emit("recalc_median_ms", string.format("%.2f", median(R)))
emit("step_median_ms", string.format("%.2f", median(S)))
recalculate()
emit("heap_end_mb", mb(wasm_heap()))
emit("lua_end_mb", string.format("%.1f", collectgarbage("count") / 1024))
if (arg and arg[3] == "1") or os.getenv("FILELIST") then
  local t = {}; for p in pairs(FILELOG) do t[#t + 1] = p end; table.sort(t)
  for _, p in ipairs(t) do print("FILE " .. p) end
end
emit("done", 1)
