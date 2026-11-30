-- Shims that let Path of Building 2 (written for LuaJIT) run on PUC Lua 5.2 compiled to WebAssembly.
-- Loaded before PoB2 starts. Nothing here touches the PoB2 sources; they are translated in memory by dialect.lua.

-- 1. LuaJIT globals that Lua 5.2 lacks (LUA_COMPAT_ALL provides most; keep fallbacks).
unpack = unpack or table.unpack
loadstring = loadstring or load
table.maxn = table.maxn or function(t)
  local n = 0
  for k in pairs(t) do if type(k) == "number" and k > n then n = k end end
  return n
end

-- 2. `jit` module: Launch.lua calls jit.opt.start(...), Main.lua may call require("jit").off().
local noop = function() end
local jit = { version = "none", os = "Linux", arch = "wasm32", opt = { start = noop }, on = noop, off = noop,
  flush = noop, status = function() return false end }
_G.jit = jit
package.preload["jit"] = function() return jit end

-- 3. lcurl.safe: HeadlessWrapper already short-circuits it; an empty module is the safety net.
package.preload["lcurl.safe"] = function() return {} end

-- 4. Files PoB2 opens (io.open, io.lines, loadfile, dofile, require). Paths as given, relative to the working directory.
FILELOG, PROBELOG = {}, {}
local function note(path, mode)
  if type(path) == "string" and (mode == nil or not tostring(mode):find("[wa]")) then FILELOG[path] = true end
end
local io_open, io_lines = io.open, io.lines
-- Tree images (.dds.zst up to 40 MB, .png) are only probed for existence; headless PoB2 never decodes them.
-- The probe is answered here, so the files are never downloaded.
local probe = { close = function() return true end }
local function isImage(p) return p:find("%.dds%.zst$") or p:find("%.dds$") or p:find("%.png$") end
io.open = function(p, m)
  if type(p) == "string" and isImage(p) and (m == nil or m == "r" or m == "rb") then
    PROBELOG[p] = true
    return probe
  end
  local f, e = io_open(p, m)
  if f then note(p, m) end
  return f, e
end
io.lines = function(p, ...)
  if p then note(p) end
  return io_lines(p, ...)
end

-- 5. PoB2's dialect (+=, ?., continue, |a| -> expr) is translated in memory at load time; line numbers stay identical.
local dialect = dofile("/engine/dialect.lua")
engine_dialect = dialect -- api.lua reads the translate and compile times from it
local function loadsrc(path)
  local f, err = io_open(path, "rb")
  if not f then return nil, err end
  local text = f:read("*a")
  f:close()
  note(path)
  -- dkjson blocks globals with `local _ENV = nil` (a no-op on LuaJIT) but encodes with `table.sort`, which has no local copy:
  -- on Lua 5.2 encoding fails. The statement is dropped; the line count stays.
  if path:find("dkjson%.lua$") then text = text:gsub("\nlocal _ENV = nil[^\n]*", "\n-- _ENV left alone", 1) end
  return dialect.compile(text, "@" .. path)
end
loadfile = function(p) return loadsrc(p) end
dofile = function(p)
  local f, e = loadsrc(p)
  if not f then error(e, 0) end
  return f()
end
package.searchers[2] = function(name)
  local p = package.searchpath(name, package.path)
  if not p then return "\n\tno file for '" .. name .. "' on package.path" end
  local f, e = loadsrc(p)
  if not f then error("error loading module '" .. name .. "' from file '" .. p .. "':\n\t" .. tostring(e), 0) end
  return f, p
end

-- 6. LuaJIT exposes `bit` as a global; PoB2 relies on that (Common.lua).
bit = require("bit")

-- 7. string.format("%d", x) fails on PUC Lua 5.2 where LuaJIT prints a number: for inf/nan, and for values beyond
--    the C `long`, which is 32 bits on WebAssembly. Only text of breakdowns is affected. On failure retry with
--    "%d" turned into "%.0f" (exact for integers up to 2^53), non-finite numbers clamped.
local sformat, pcall_, select_, gsub_ = string.format, pcall, select, string.gsub
local BIG = 2 ^ 63
local function widen(fmt)
  return (gsub_(fmt, "%%([%-%+ #0%.%d]*)([%a%%])", function(flags, c)
    if c == "d" or c == "i" then return "%" .. flags:gsub("%.%d*", "") .. ".0f" end
  end))
end
string.format = function(fmt, ...)
  local ok, res = pcall_(sformat, fmt, ...)
  if ok then return res end
  local args, n = { ... }, select_("#", ...)
  for i = 1, n do
    local v = args[i]
    if type(v) == "number" then
      if v ~= v then args[i] = 0 elseif v > BIG then args[i] = BIG elseif v < -BIG then args[i] = -BIG end
    end
  end
  return sformat(widen(fmt), unpack(args, 1, n))
end

-- 9. Signs of life. While Lua works the page cannot hear from it, so a slow phone looks like a hung engine. A count hook
--    runs every ALIVE_COUNT VM instructions and, at most every ALIVE_MS, prints the line host.ts (ALIVE_LINE) turns into
--    an `alive` message for the page. Printing is the only way out of Lua the WebAssembly build has. New coroutines
--    inherit the hook (Lua 5.2 copies it when a thread is created). Nothing of PoB2 is touched.
do
  local ALIVE_COUNT, ALIVE_MS = 200000, 200
  local now, print_, sethook = wasm_now, print, debug.sethook
  if now and sethook then
    local last = now()
    sethook(function()
      local t = now()
      if t - last >= ALIVE_MS then
        last = t
        print_("@@alive@@")
      end
    end, "", ALIVE_COUNT)
  end
end

-- 10. Step reports. plannerStep(key, done, total) prints one line, "@@step@@ key done total", that host.ts (STEP_PREFIX) turns
--     into a `step` message, so the page can say what a long command is doing. The shared choosing functions in api.lua call it;
--     a long run of steps is thinned to about 30 lines per key (always the first and the last) so a command stays under about 60
--     lines. It changes no result: it only prints.
do
  local print_, ceil = print, math.ceil
  local MAX_LINES = 30
  function plannerStep(key, done, total)
    if total > MAX_LINES and done > 0 and done < total and done % ceil(total / MAX_LINES) ~= 0 then return end
    print_(string.format("@@step@@ %s %d %d", key, done, total))
  end
end
