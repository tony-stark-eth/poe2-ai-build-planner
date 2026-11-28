// Tests of lua/dialect.lua on the WebAssembly engine under Node (see engine/test.sh).
//   (a) every construct, strings and comments, nesting, line numbers, unknown syntax
//   (b) every Lua file of a PoB2 clone compiles after translation
//   (c) files without any extension come out byte for byte unchanged
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { before, describe, it } from "node:test";
import { bareEngine } from "../node/load.mjs";

let engine;
const DRIVER = `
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

before(async () => {
  engine = await bareEngine();
  engine.module.FS.mkdir("/t");
  engine.run(DRIVER, "=driver");
});

const newlines = (s) => (s.match(/\n/g) ?? []).length;

/** Translates `src`; returns { out, counts } or { error }. */
function translate(src) {
  engine.module.FS.writeFile("/t/in.lua", src);
  const r = engine.run("return xlate()", "=x");
  if (r.startsWith("ERR ")) return { error: r.slice(4) };
  const out = Buffer.from(engine.module.FS.readFile("/t/out.lua")).toString("utf8");
  const [compound, optional, continues, lambdas] = r.slice(3).split(" ").map(Number);
  return { out, counts: { compound, optional, continues, lambdas } };
}

/** Translates and runs `src`; returns the text of its first result. */
function run(src) {
  const t = translate(src);
  assert.equal(t.error, undefined, t.error);
  assert.equal(newlines(t.out), newlines(src), "line count changed");
  return engine.run("return exec()", "=x");
}

const cases = (title, list) =>
  describe(title, () => {
    for (const [name, src, want] of list) {
      it(name, () => assert.equal(run(src), want));
    }
  });

cases("compound assignment", [
  ["+=", "local a = 1 a += 2 return a", "3"],
  ["-=", "local a = 5 a -= 2 return a", "3"],
  ["*=", "local a = 5 a *= 2 return a", "10"],
  ["/=", "local a = 9 a /= 2 return a", "4.5"],
  ["%=", "local a = 9 a %= 4 return a", "1"],
  ["^=", "local a = 3 a ^= 2 return a", "9"],
  ["..=", 'local a = "x" a ..= "y" return a', "xy"],
  ["right side with lower precedence is grouped", "local a = 2 a *= 2 + 3 return a", "10"],
  ["right side with `or`", "local a = 1 a += nil or 4 return a", "5"],
  ["right side with `..` and numbers", 'local a = "n" a ..= 1 .. 2 return a', "n12"],
  [
    "field and index targets",
    "local t = { x = { 1, 2 } } t.x[2] += 5 t.y = 1 t.y -= 3 return t.x[2] .. ':' .. t.y",
    "7:-2",
  ],
  ["right side holds a function", "local a = 1 a += (function() return 2 end)() return a", "3"],
  [
    "right side holds a function expression with blocks",
    "local a = 1 a += (function() if true then return 5 end end)() return a",
    "6",
  ],
  [
    "call and index in the right side",
    "local t = { 4 } local a = 1 a += #t + t[1] + select('#', 1, 2) return a",
    "8",
  ],
  ["two statements on one line", "local a, b = 1, 1 a += 1 b += 2 return a .. b", "23"],
  ["inside a one-line if", "local a = 1 if a == 1 then a += 1 else a -= 1 end return a", "2"],
  ["followed by `end`", "local a = 0 for i = 1, 3 do a += i end return a", "6"],
  ["right side over several lines", "local a = 1\na +=\n  2 +\n  3\nreturn a", "6"],
  ["right side with a comment inside", "local a = 1\na += 2 -- two\n  + 3\nreturn a", "6"],
  ["the next statement starts with a name", "local a, b = 1, 0\na += 1\nb = a\nreturn b", "2"],
  ["the next statement starts with a keyword", "local a = 1 a += 1 local b = a return b", "2"],
  ["with `?.` in the right side", "local a, t = 1, nil a += t?.x or 4 return a", "5"],
  ["with a lambda in the right side", "local a = 1 local f = |x| -> x + 1 a += f(1) return a", "3"],
]);
describe("compound assignment refuses a target with a call", () => {
  it("fails with chunk and line", () => {
    const t = translate("local o = {}\nlocal function f() return o end\nf().n += 1\n");
    assert.match(t.error ?? "", /^t:3: compound assignment target holds a call/);
  });
});

cases("optional chaining", [
  ["nil base", "local a = nil return a?.b", "nil"],
  ["present base", "local a = { b = 7 } return a?.b", "7"],
  ["index form", "local a = { 5 } local k = 1 return a?.[k]", "5"],
  ["index form with nil base", "local a local k = 1 return tostring(a?.[k])", "nil"],
  ["chain, all present", "local a = { b = { c = 3 } } return a?.b?.c", "3"],
  ["chain, nil in the middle", "local a = { } return tostring(a?.b?.c)", "nil"],
  ["chain, nil at the start", "local a return tostring(a?.b?.c)", "nil"],
  ["after a field path", "local t = { x = { y = 2 } } return t.x?.y", "2"],
  ["after an index", "local t = { { y = 2 } } return t[1]?.y", "2"],
  ["after a call", "local function f() return { y = 9 } end return f()?.y", "9"],
  [
    "after a method call",
    "local o = { v = { y = 4 } } function o:get() return self.v end return o:get()?.y",
    "4",
  ],
  ["in an arithmetic expression", "local a = { b = 2 } return (a?.b or 0) + 1", "3"],
  ["under `not`", "local a = { b = false } return tostring(not a?.b)", "true"],
  ["with a method call after it", "local a = { s = 'x' } return a?.s:upper()", "X"],
  [
    "in a table constructor",
    "local a = { b = 1 } local t = { v = a?.b, w = a?.c } return tostring(t.v) .. tostring(t.w)",
    "1nil",
  ],
]);

cases("continue", [
  ["for loop", "local s = 0 for i = 1, 5 do if i % 2 == 0 then continue end s = s + i end return s", "9"],
  [
    "while loop",
    "local i, s = 0, 0 while i < 5 do i = i + 1 if i == 3 then continue end s = s + i end return s",
    "12",
  ],
  [
    "repeat loop",
    "local i, s = 0, 0 repeat i = i + 1 if i == 2 then continue end s = s + i until i >= 4 return s",
    "8",
  ],
  [
    "generic for",
    "local s = '' for _, v in ipairs({ 'a', 'b', 'c' }) do if v == 'b' then continue end s = s .. v end return s",
    "ac",
  ],
  [
    "nested loops, inner only",
    "local s = 0 for i = 1, 3 do for j = 1, 3 do if j == 2 then continue end s = s + 1 end end return s",
    "6",
  ],
  [
    "nested loops, both",
    "local s = 0 for i = 1, 3 do if i == 2 then continue end for j = 1, 3 do if j == 2 then continue end s = s + 1 end end return s",
    "4",
  ],
  [
    "two continues in one loop",
    "local s = 0 for i = 1, 6 do if i == 2 then continue end if i == 4 then continue end s = s + i end return s",
    "15",
  ],
  [
    "loop header with a function call",
    "local s = 0 for i = 1, select('#', 1, 2, 3) do if i == 2 then continue end s = s + i end return s",
    "4",
  ],
  [
    "loop header with a function body that has loops",
    "local n = 0 for _, f in ipairs({ function() for k = 1, 2 do n = n + 1 end end }) do f() if n then continue end n = -1 end return n",
    "2",
  ],
  [
    "continue after a local declaration",
    "local s = 0 for i = 1, 3 do local x = i * 2 if i == 2 then continue end s = s + x end return s",
    "8",
  ],
  ["a variable called continue is left alone", "local continue = 5 return continue", "5"],
  ["a field called continue is left alone", "local t = { continue = 6 } return t.continue", "6"],
  [
    "a method called continue is left alone",
    "local t = { continue = function() return 7 end } return t:continue()",
    "7",
  ],
  ["assignment to continue is left alone", "continue = 8 return continue", "8"],
]);
describe("continue refuses what it cannot translate", () => {
  it("outside of a loop", () => {
    assert.match(translate("local a = 1\ncontinue\n").error ?? "", /^t:2: 'continue' outside of a loop/);
  });
  it("in a function inside a loop", () => {
    const t = translate("for i = 1, 2 do\n  local f = function()\n    continue\n  end\nend\n");
    assert.match(t.error ?? "", /^t:3: 'continue' outside of a loop/);
  });
});

cases("lambda", [
  ["two parameters", "local f = |a, b| -> a + b return f(2, 3)", "5"],
  ["one parameter as an argument", "local function ap(f, v) return f(v) end return ap(|x| -> x * 2, 4)", "8"],
  ["no parameter", "local function call(f) return f() end return call(|| -> 7)", "7"],
  ["nested lambdas", "local f = |a| -> |b| -> a + b return f(1)(2)", "3"],
  [
    "body with brackets and a call",
    "local f = |t| -> t[1] + #t + select('#', 1, 2) return f({ 10, 20 })",
    "14",
  ],
  ["body with and / or", "local f = |x| -> x and 1 or 2 return f(false)", "2"],
  ["body over several lines", "local f = |a|\n  -> a +\n  1\nreturn f(1)", "2"],
  ["as the last argument", "local function ap(v, f) return f(v) end return ap(3, |x| -> x * x)", "9"],
  [
    "between other arguments",
    "local function ap(f, v, w) return f(v) + w end return ap(|x| -> x + 1, 1, 10)",
    "12",
  ],
  ["in a table constructor", "local t = { f = |x| -> x + 1, g = 2 } return t.f(1) + t.g", "4"],
  ["body that is a function expression", "local f = |x| -> function() return x end return f(5)()", "5"],
]);

describe("things that must come out unchanged", () => {
  const same = {
    "operators in strings": `local s = "a += b ?. c -= 1 |x| -> x continue"\nlocal t = 'x ..= y'\nreturn s .. t\n`,
    "operators in a line comment": "local a = 1 -- a += 1, b?.c, continue, |x| -> x\nreturn a\n",
    "operators in a long comment":
      "--[[ a += 1\nb?.c\ncontinue ]]\nlocal a = 1\n--[==[ |x| -> x ]] ]==]\nreturn a\n",
    "operators in a long string":
      "local s = [[ a += 1\nb?.c |x| -> x ]]\nreturn s .. [==[ ]] continue ]==]\n",
    "escaped quotes": `local s = "say \\"a += b\\" now" return s\n`,
    "a line break escaped in a string": `local s = "a \\\n+= b" return s\n`,
    "comparison operators": "local a = 1 return a <= 2 and a >= 1 and a ~= 3 and a == 1\n",
    "a comment line of equal signs": "--========\nlocal a = 1\n--[=====[\nx\n]=====]\nreturn a\n",
    numbers: "return 0x1p4 + 1e-3 + 3.5e+2 + .5 + 0xFF\n",
    "CRLF line ends": "local a = 1\r\nlocal b = 2\r\nreturn a + b\r\n",
    "byte order and odd bytes inside a string": 'local s = "\\239\\187\\191 \xc3\xa4 ~= ?"\nreturn s\n',
    "bit operations by call": "return bit.bor(1, 2) + bit.band(3, 1)\n",
    "empty file": "",
    "only a comment": "-- a += 1",
  };
  for (const [name, src] of Object.entries(same)) {
    it(name, () => {
      const t = translate(src);
      assert.equal(t.error, undefined);
      assert.equal(t.out, src);
      assert.deepEqual(t.counts, { compound: 0, optional: 0, continues: 0, lambdas: 0 });
    });
  }
});

describe("line numbers", () => {
  it("stay the same, also in the error message of the translated chunk", () => {
    const src =
      "local a = 1\na +=\n  1\nlocal t = { x = 1 }\nlocal v = t?.x\nfor i = 1, 2 do\n  if i == 1 then\n    continue\n  end\nend\nlocal f = |x|\n  -> x\nerror('boom')\n";
    const t = translate(src);
    assert.equal(newlines(t.out), newlines(src));
    engine.module.FS.writeFile("/t/in.lua", src);
    engine.run("xlate()", "=x");
    const msg = engine.run("return exec()", "=x");
    assert.match(msg, /^RUNERR out:13: boom/);
  });
});

describe("unknown syntax fails at load time with chunk and line", () => {
  // The first two lines make the translator look at the file at all; a file without any extension goes straight to
  // Lua's own parser, which names file and line as well.
  const head = "local a = 1\na += 1\n";
  const bad = {
    "a bit operator": [`${head}local b = a | 2\n`, /^t:3: unsupported use of '\|'/],
    "a lambda without arrow": [`${head}local f = |a| a\n`, /^t:3: unsupported use of '\|'/],
    "a stray arrow": [`${head}local b = a -> 2\n`, /^t:3: unsupported use of '->'/],
    "an unknown symbol": [`${head}local b = !a\n`, /^t:3: unexpected symbol '!'/],
    "a tilde": [`${head}\nlocal b = ~a\n`, /^t:4: unexpected symbol '~'/],
    "a question mark": [`${head}local b = a ? 1 : 2\n`, /^t:3: unexpected symbol '\?'/],
    "an unfinished string": [`${head}local s = "abc\nlocal b = 1\n`, /^t:3: unfinished string/],
    "an unfinished long string": [`${head}local s = [[ abc\n`, /^t:3: unfinished long string/],
    "an unfinished long comment": [`${head}--[[ abc\n`, /^t:3: unfinished long comment/],
    "a compound assignment without a target": ["+= 1\n", /^t:1: /],
    "a compound assignment without a value": ["local a = 1\na +=\n", /^t:2: /],
    "?. without a name": ["local a = {}\nlocal b = a?.\n", /^t:2: /],
  };
  for (const [name, [src, pattern]] of Object.entries(bad)) {
    it(name, () => assert.match(translate(src).error ?? "(no error)", pattern));
  }
});

describe("counts", () => {
  it("every construct is counted once", () => {
    const src =
      "local a = 1\na += 1\na ..= 'x'\nlocal b = a?.c\nlocal f = |x| -> x\nfor i = 1, 2 do continue end\n";
    assert.deepEqual(translate(src).counts, { compound: 2, optional: 1, continues: 1, lambdas: 1 });
  });
});

// (b) and (c) need a clone of PoB2: POB2_CLONE is mounted at /clone by engine/test.sh
const clone = process.env.POB2_CLONE;
// Written for Lua 5.3 (bit operators); sha1/init.lua picks it only when _VERSION says 5.3, so PoB2 never loads it here.
const LUA53_ONLY = ["runtime/lua/sha1/lua53_ops.lua"];
describe("every Lua file of the PoB2 clone", { skip: clone ? false : "POB2_CLONE is not set" }, () => {
  let rows = [];
  const lua53 = [];
  before(() => {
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
    const FS = engine.module.FS;
    FS.mkdir("/pob2");
    FS.mount(engine.module.NODEFS, { root: clone }, "/pob2");
    FS.writeFile("/t/list.txt", files.join("\n"));
    rows = engine
      .run("return sweep()", "=sweep")
      .split("\n")
      .map((l) => l.split("\t"));
    for (const row of rows) {
      if (LUA53_ONLY.includes(row[0] ?? "")) lua53.push(row);
    }
    rows = rows.filter((row) => !LUA53_ONLY.includes(row[0] ?? ""));
    console.log(
      `  ${rows.length} files; commit ${readFileSync(join(clone, ".git", "HEAD"), "utf8")
        .trim()
        .slice(0, 40)}`,
    );
  });

  it("(b) compile after translation", () => {
    assert.ok(rows.length > 100, `only ${rows.length} files found`);
    const failures = rows.filter(([, status]) => status !== "ok" && !status.startsWith("FAIL changed"));
    assert.deepEqual(
      failures.map(([path, status]) => `${path}: ${status}`),
      [],
    );
  });

  it("the files written for Lua 5.3 still fail, so that the exclusion stays honest", () => {
    assert.equal(lua53.length, LUA53_ONLY.length);
    for (const [, status] of lua53) assert.match(status ?? "", /unexpected symbol/); // from the translator's lexer or, as the pre-check skips the file, from `load`
  });

  it("(c) files without any extension come out unchanged, the lexer round-trips all", () => {
    const failures = rows.filter(([, status]) => status.startsWith("FAIL"));
    assert.deepEqual(
      failures.map(([path, status]) => `${path}: ${status}`),
      [],
    );
    const plain = rows.filter(([, , detail]) => detail?.includes("ext=false"));
    assert.ok(plain.length > 100, `only ${plain.length} files without extensions`);
  });

  it("(d) the pre-check skips most files, never one that holds an extension, and never changes a file it skips", () => {
    const skipped = rows.filter(([, , detail]) => detail?.includes(" skipped"));
    assert.ok(skipped.length > rows.length / 2, `only ${skipped.length} of ${rows.length} files skipped`);
    assert.deepEqual(
      skipped.filter(([, , detail]) => detail?.includes("ext=true")).map(([path]) => path),
      [],
    );
    const passed = rows.length - skipped.length;
    console.log(`  the pre-check lets ${passed} of ${rows.length} files through to the tokenizer`);
  });

  it("reports which files use the extensions", () => {
    const used = rows.filter(([, , detail]) => detail?.includes("ext=true"));
    console.log(`  ${used.length} of ${rows.length} files hold extensions:`);
    for (const [path, , detail] of used) console.log(`    ${path} ${detail?.trim()}`);
    assert.ok(used.length > 0);
  });
});
