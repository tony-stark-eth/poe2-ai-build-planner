-- Commands for the engine. The host calls engine_api.<name>(text) and gets text back (JSON where it is structured).
-- Loaded by the host after dialect.lua, report.lua and prelude.lua are in /engine/. Working directory: <pob2>/src.
dofile("/engine/prelude.lua")
local report = dofile("/engine/report.lua")

engine_api = {}

local function recalculate()
  build.buildFlag = true
  runCallback("OnFrame")
end

-- Starts PoB2 headless. Returns {"startMs": n}.
function engine_api.start()
  wasm_setenv("CI", "true") -- keeps PoB2 from loading its mod cache (HeadlessWrapper)
  arg = { [0] = "engine" } -- Main.lua reads the command line
  package.path = "../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
  local t0 = wasm_now()
  dofile("HeadlessWrapper.lua")
  if not build then error("PoB2 did not start: " .. tostring(__mainObject__ and __mainObject__.promptMsg), 0) end
  return string.format('{"startMs":%.0f}', wasm_now() - t0)
end

-- Loads a build from XML, calculates, and returns the headline numbers as JSON.
function engine_api.loadBuild(xml)
  loadBuildFromXML(xml, "engine")
  recalculate()
  return report.json(build.calcsTab.mainOutput)
end

-- Same numbers as "CHECK Key=value" lines, for the comparison with LuaJIT.
function engine_api.loadBuildLines(xml)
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
