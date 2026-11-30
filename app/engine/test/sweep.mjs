// The translator's Lua driver and the sweep over every Lua file of a PoB2 clone, shared by translator.test.mjs and
// head-smoke.test.mjs.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

export const DRIVER = `
local d = dofile("/engine/dialect.lua")
local function slurp(p) local f = assert(io.open(p, "rb")); local t = f:read("*a"); f:close(); return t end
-- translate /t/in.lua to /t/out.lua; "OK c o k l" or "ERR message"
function xlate()
  local ok, out, st = pcall(d.transform, slurp("/t/in.lua"), "t")
  if not ok then return "ERR " .. tostring(out) end
  local g = io.open("/t/out.lua", "wb"); g:write(out); g:close()
  return string.format("OK %d %d %d %d", st.compound, st.optional, st.continues, st.lambdas)
end
-- run the translated chunk, give back the first result as text
function exec()
  local fn, e = load(slurp("/t/out.lua"), "=out")
  if not fn then return "LOADERR " .. e end
  local ok, r = pcall(fn)
  return ok and tostring(r) or ("RUNERR " .. tostring(r))
end
-- all files named in /t/list.txt: compile as PoB2's loader does, round-trip the lexer, check unchanged files
function sweep()
  local lines = {}
  for path in slurp("/t/list.txt"):gmatch("[^\\n]+") do
    local text = slurp("/pob2/" .. path)
    local fn, err = d.compile(text, "@" .. path)
    local status = fn and "ok" or ("FAIL " .. tostring(err):gsub("\\n.*", ""))
    text = d.prepare(text)
    local lexOk, T, X = pcall(d.lex, text, path)
    local detail = ""
    if lexOk then
      if table.concat(X) ~= text then status = "FAIL lexer round trip differs: " .. path end
      local ext, prev = false, nil
      for i = 1, #T do
        local x = X[i]
        if T[i] ~= "ws" and T[i] ~= "com" then
          if (T[i] == "op" and (x == "+=" or x == "-=" or x == "*=" or x == "/=" or x == "%=" or x == "^=" or x == "..="
              or x == "?." or x == "->" or x == "|")) or (T[i] == "name" and x == "continue" and prev ~= "goto" and prev ~= "::") then
            ext = true
            break
          end
          prev = x
        end
      end
      local out, st = d.transform(text, path)
      -- where the pre-check says "nothing to do", the full translation (tokenizer) must leave the text alone too
      if not d.precheck(text) then
        local full = d.transform(text, path, true)
        if full ~= text then status = "FAIL pre-check skipped a file the translator changes: " .. path end
        detail = detail .. " skipped"
      end
      if not ext and out ~= text then status = "FAIL changed a file without extensions: " .. path end
      if ext and out == text then detail = " (extension token found but nothing translated)" end
      detail = detail .. string.format(" c=%d o=%d k=%d l=%d ext=%s", st.compound, st.optional, st.continues, st.lambdas, tostring(ext))
    elseif status == "ok" then
      status = "FAIL lexer: " .. tostring(T)
    end
    lines[#lines + 1] = path .. "\\t" .. status .. "\\t" .. detail
  end
  return table.concat(lines, "\\n")
end
`;

// Written for Lua 5.3 (bit operators); sha1/init.lua picks it only when _VERSION says 5.3, so PoB2 never loads it here.
export const LUA53_ONLY = ["runtime/lua/sha1/lua53_ops.lua"];

/** The Lua files of the clone under src and runtime/lua, as paths relative to the clone. */
export function luaFiles(clone) {
  const files = [];
  const walk = (dir) => {
    for (const name of readdirSync(join(clone, dir)).sort()) {
      const rel = `${dir}/${name}`;
      if (statSync(join(clone, rel)).isDirectory()) walk(rel);
      else if (name.endsWith(".lua")) files.push(rel);
    }
  };
  walk("src");
  walk("runtime/lua");
  return files;
}

/** Runs the sweep in an engine that has the DRIVER loaded; rows of [path, status, detail] with the Lua 5.3 files left out. */
export function sweepClone(engine, clone) {
  const FS = engine.module.FS;
  FS.mkdir("/pob2");
  FS.mount(engine.module.NODEFS, { root: clone }, "/pob2");
  FS.writeFile("/t/list.txt", luaFiles(clone).join("\n"));
  const all = engine
    .run("return sweep()", "=sweep")
    .split("\n")
    .map((l) => l.split("\t"));
  return {
    rows: all.filter((row) => !LUA53_ONLY.includes(row[0] ?? "")),
    lua53: all.filter((row) => LUA53_ONLY.includes(row[0] ?? "")),
  };
}
