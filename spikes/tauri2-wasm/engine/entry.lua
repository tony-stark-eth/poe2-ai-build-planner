-- Wasm entry: load shims, run the unchanged bench.lua (or another script from BENCH), print memory/file stats.
dofile("/engine/prelude.lua")
local script = os.getenv("BENCH") or "/spike/bench.lua"
dofile(script)
local function status(k) for l in io.lines("/proc/self/status") do local v = l:match("^" .. k .. ":%s+(%d+)"); if v then return tonumber(v) end end end
print(string.format("WASM heap_mb=%.1f node_rss_mb=%.1f node_hwm_mb=%.1f lua_kb=%d", wasm_heap() / 1048576, status("VmRSS") / 1024, status("VmHWM") / 1024, collectgarbage("count")))
if (os.getenv("FILELOG") or "") ~= "" then
  local n, total, list = 0, 0, {}
  for p in pairs(FILELOG) do
    local f = io.open(p, "rb")
    if f then local sz = f:seek("end"); f:close(); n = n + 1; total = total + sz; list[#list + 1] = { p, sz } end
  end
  local nImg, tImg = 0, 0
  for _, e in ipairs(list) do if e[1]:find("%.zst$") or e[1]:find("%.dds$") or e[1]:find("%.png$") then nImg = nImg + 1; tImg = tImg + e[2] end end
  print(string.format("FILES images(.zst/.dds/.png) count=%d mb=%.2f; without images count=%d mb=%.2f", nImg, tImg / 1048576, n - nImg, (total - tImg) / 1048576))
  table.sort(list, function(a, b) return a[2] > b[2] end)
  print(string.format("FILES count=%d total_mb=%.2f", n, total / 1048576))
  local k = 0
  for _, e in ipairs(list) do if not (e[1]:find("%.zst$") or e[1]:find("%.dds$") or e[1]:find("%.png$")) and k < 5 then k = k + 1; print(string.format("FILES top_noimg%d %.2f MB %s", k, e[2] / 1048576, e[1])) end end
  for i = 1, math.min(5, #list) do print(string.format("FILES top%d %.2f MB %s", i, list[i][2] / 1048576, list[i][1])) end
end
