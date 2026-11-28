-- Shims that let Path of Building 2 (written for LuaJIT) run on PUC Lua 5.2 compiled to Wasm.
-- Loaded before HeadlessWrapper.lua / bench.lua. Nothing here touches the PoB2 sources.

-- 1. LuaJIT globals that Lua 5.2 lacks (with LUA_COMPAT_ALL most exist; keep fallbacks).
unpack = unpack or table.unpack
loadstring = loadstring or load
table.maxn = table.maxn or function(t) local n = 0 for k in pairs(t) do if type(k) == "number" and k > n then n = k end end return n end
-- setfenv/getfenv are not used by PoB2 (grep clean); not shimmed.

-- 2. `jit` module: Launch.lua calls jit.opt.start(...), Main.lua may call require("jit").off().
local noop = function() end
local jit = { version = "none", os = "Linux", arch = "wasm32", opt = { start = noop }, on = noop, off = noop, flush = noop, status = function() return false end }
_G.jit = jit
package.preload["jit"] = function() return jit end

-- 3. `ffi`: bench.lua only uses it for clock_gettime(CLOCK_MONOTONIC). Fake just that.
package.preload["ffi"] = function()
  return {
    cdef = noop,
    new = function() return { tv_sec = 0, tv_nsec = 0 } end,
    C = { clock_gettime = function(_, ts)
      local ms = wasm_now(); ts.tv_sec = math.floor(ms / 1000); ts.tv_nsec = (ms % 1000) * 1e6; return 0
    end },
  }
end

-- 4. lcurl.safe: HeadlessWrapper already short-circuits it; provide an empty module as a safety net.
package.preload["lcurl.safe"] = function() return {} end

-- 5. File-open log: every file PoB2 opens (io.open, io.lines, loadfile, dofile, require).
FILELOG = {}
local function note(path, mode)
  if type(path) == "string" and (mode == nil or not tostring(mode):find("[wa]")) then FILELOG[path] = true end
end
local io_open, io_lines = io.open, io.lines
io.open = function(p, m) local f, e = io_open(p, m); if f then note(p, m) end return f, e end
io.lines = function(p, ...) if p then note(p) end return io_lines(p, ...) end

-- 6. PoB2 uses compound assignment (`x += 1`, `s ..= "a"`), a syntax of the LuaJIT build in the test image
--    that no PUC Lua parses; also `?.` and `continue` (see dialect.lua). Rewrite it in memory at load time (line numbers stay identical; the clone is never touched).
local dialect = dofile("/engine/dialect.lua")
local transform = dialect.transform
function loadsrc(path)
  local f, err = io_open(path, "rb"); if not f then return nil, err end
  local text = f:read("*a"); f:close(); note(path)
  if text:sub(1, 3) == "\239\187\191" then text = text:sub(4) end
  if text:sub(1, 1) == "#" then text = "--" .. text end
  return load(transform(text), "@" .. path)
end
function transformCount() return dialect.compound, dialect.optional, dialect.continues end
loadfile = function(p) return loadsrc(p) end
dofile = function(p) local f, e = loadsrc(p); if not f then error(e, 0) end return f() end
package.searchers[2] = function(name)
  local p = package.searchpath(name, package.path)
  if not p then return "\n\tno file for '" .. name .. "' on package.path" end
  local f, e = loadsrc(p)
  if not f then error("error loading module '" .. name .. "' from file '" .. p .. "':\n\t" .. tostring(e), 0) end
  return f, p
end

-- 7. LuaJIT exposes `bit` as a global; PoB2 relies on that (Common.lua).
bit = require("bit")

-- 8. string.format("%d", x) with inf/nan/huge x errors on PUC Lua 5.2, LuaJIT prints a number. Only breakdown text is
--    affected; retry with non-representable numbers clamped. (pcall on every call: small overhead, noted in README.)
local sformat, pcall_, select_ = string.format, pcall, select
local BIG = 2 ^ 53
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
  return sformat(fmt, unpack(args, 1, n))
end
