-- Source translator for the Lua dialect of Path of Building 2 (the LuaJIT build it runs on accepts a few extensions
-- that no PUC Lua parses). Works on tokens, not on lines: strings, long strings, comments and numbers are known to
-- the lexer, so an operator inside a string or a comment is never touched.
--
--   a += b   -=  *=  /=  %=  ^=  ..=    ->  a = a + (b)      (the target must not contain a call)
--   a?.b     a?.[k]                      ->  (a or {}).b      (a or {})[k]
--   continue                             ->  goto __contN, with ::__contN:: before the end of the enclosing loop
--   |a, b| -> expr                       ->  function(a, b) return expr end
--
-- Line numbers are kept. Source text that holds none of these comes out byte for byte unchanged. Anything the
-- translator does not know fails at load time with chunk name and line; it never translates silently wrong.
local M = {}

local KEYWORDS = {}
for w in ([[and break do else elseif end false for function goto if in local nil not or repeat return then true until
  while]]):gmatch("%a+") do
  KEYWORDS[w] = true
end

local COMPOUND = { ["+="] = "+", ["-="] = "-", ["*="] = "*", ["/="] = "/", ["%="] = "%", ["^="] = "^", ["..="] = ".." }
local OP3 = { ["..."] = true, ["..="] = true }
local OP2 = {
  ["=="] = true, ["~="] = true, ["<="] = true, [">="] = true, [".."] = true, ["::"] = true, ["+="] = true,
  ["-="] = true, ["*="] = true, ["/="] = true, ["%="] = true, ["^="] = true, ["?."] = true, ["->"] = true,
}
local OP1 = {}
for c in ("+-*/%^#<>=(){}[];:,.|"):gmatch(".") do
  OP1[c] = true
end
local BINARY = {
  ["+"] = true, ["-"] = true, ["*"] = true, ["/"] = true, ["%"] = true, ["^"] = true, [".."] = true, ["=="] = true,
  ["~="] = true, ["<"] = true, ["<="] = true, [">"] = true, [">="] = true,
}
local OPENERS = { ["("] = ")", ["["] = "]", ["{"] = "}" }
local CLOSERS = { [")"] = true, ["]"] = true, ["}"] = true }

local function fail(chunk, line, msg)
  error(string.format("%s:%d: %s", chunk, line, msg), 0)
end

local function countLines(s)
  local _, n = s:gsub("\n", "\n")
  return n
end

-- Splits `src` into tokens. Returns parallel arrays: types, texts, lines (line of the first character).
-- Types: ws, com, name, kw, num, str, op. The texts concatenate back to `src`.
local function lex(src, chunk)
  local T, X, N = {}, {}, {}
  local n, pos, line, len = 0, 1, 1, #src
  local find, sub = string.find, string.sub
  local function push(t, e)
    n = n + 1
    T[n], X[n], N[n] = t, sub(src, pos, e), line
    line = line + countLines(X[n])
    pos = e + 1
  end
  local function longEnd(from, eq) -- end index of a long bracket body that started with `eq` equal signs
    local a, b = find(src, "]" .. eq .. "]", from, true)
    return b, a
  end
  while pos <= len do
    local c = sub(src, pos, pos)
    if find(c, "%s") then
      local _, e = find(src, "^%s+", pos)
      push("ws", e)
    elseif c == "-" and sub(src, pos + 1, pos + 1) == "-" then
      local eq = src:match("^%-%-%[(=*)%[", pos)
      if eq then
        local e = longEnd(pos + 4 + #eq, eq)
        if not e then fail(chunk, line, "unfinished long comment") end
        push("com", e)
      else
        local e = find(src, "\n", pos, true)
        push("com", e and e - 1 or len)
      end
    elseif find(c, "[%a_]") then
      local _, e = find(src, "^[%w_]+", pos)
      push(KEYWORDS[sub(src, pos, e)] and "kw" or "name", e)
    elseif find(c, "%d") or (c == "." and find(sub(src, pos + 1, pos + 1), "%d")) then
      local e = pos
      local hex = find(src, "^0[xX]", pos) ~= nil
      local expo = hex and "[pP]" or "[eE]"
      while e <= len do
        local d = sub(src, e, e)
        if find(d, expo) then
          e = e + 1
          if find(sub(src, e, e), "[%+%-]") then e = e + 1 end
        elseif find(d, "[%w_%.]") then
          e = e + 1
        else
          break
        end
      end
      push("num", e - 1)
    elseif c == '"' or c == "'" then
      local e = pos + 1
      while true do
        local a = find(src, "[\\\n" .. c .. "]", e)
        if not a then fail(chunk, line, "unfinished string") end
        local d = sub(src, a, a)
        if d == "\\" then
          local nx = sub(src, a + 1, a + 1)
          if nx == "\r" and sub(src, a + 2, a + 2) == "\n" then e = a + 3 else e = a + 2 end
        elseif d == "\n" then
          fail(chunk, line, "unfinished string")
        else
          e = a
          break
        end
      end
      push("str", e)
    elseif c == "[" and src:match("^%[=*%[", pos) then
      local eq = src:match("^%[(=*)%[", pos)
      local e = longEnd(pos + 2 + #eq, eq)
      if not e then fail(chunk, line, "unfinished long string") end
      push("str", e)
    else
      local three, two = sub(src, pos, pos + 2), sub(src, pos, pos + 1)
      if OP3[three] then push("op", pos + 2)
      elseif OP2[two] then push("op", pos + 1)
      elseif OP1[c] then push("op", pos)
      else fail(chunk, line, "unexpected symbol '" .. c .. "'") end
    end
  end
  return T, X, N
end

-- Finds the edits of one pass. Each edit replaces the tokens a..b (indices into the full token list) by `text`.
local function findEdits(T, X, N, chunk, ids)
  -- significant tokens only: s[k] is the full index of the k-th one
  local s, m = {}, 0
  for i = 1, #T do
    if T[i] ~= "ws" and T[i] ~= "com" then
      m = m + 1
      s[m] = i
    end
  end
  local function typ(k) return T[s[k]] end
  local function txt(k) return X[s[k]] end
  local function isOp(k, x) return k >= 1 and k <= m and T[s[k]] == "op" and X[s[k]] == x end
  local function isKw(k, x) return k >= 1 and k <= m and T[s[k]] == "kw" and X[s[k]] == x end
  local function lineOf(k) return N[s[k]] end
  local function bad(k, msg) fail(chunk, lineOf(math.min(math.max(k, 1), m)), msg) end

  local function matchForward(k)
    local depth = 0
    for j = k, m do
      if typ(j) == "op" then
        local x = txt(j)
        if OPENERS[x] then depth = depth + 1 elseif CLOSERS[x] then
          depth = depth - 1
          if depth == 0 then return j end
        end
      end
    end
    bad(k, "unbalanced '" .. txt(k) .. "'")
  end
  local function matchBack(k)
    local depth = 0
    for j = k, 1, -1 do
      if typ(j) == "op" then
        local x = txt(j)
        if CLOSERS[x] then depth = depth + 1 elseif OPENERS[x] then
          depth = depth - 1
          if depth == 0 then return j end
        end
      end
    end
    bad(k, "unbalanced '" .. txt(k) .. "'")
  end
  local function skipFunction(k) -- k at `function`; returns the position of its `end`
    local depth = 0
    for j = k, m do
      if typ(j) == "kw" then
        local x = txt(j)
        if x == "function" or x == "if" or x == "do" or x == "repeat" then depth = depth + 1
        elseif x == "end" or x == "until" then
          depth = depth - 1
          if depth == 0 then return j end
        end
      end
    end
    bad(k, "unfinished function")
  end

  -- Start (sig position) of the suffixed expression whose last token is at k.
  local function endsComponent(p)
    if p < 1 then return false end
    local t, x = typ(p), txt(p)
    return t == "name" or t == "str" or (t == "op" and (x == "]" or x == ")" or x == "}"))
  end
  local function suffixStart(k)
    local first = k
    while true do
      if k < 1 then bad(first, "cannot find the start of the expression") end
      local t, x = typ(k), txt(k)
      if t == "name" then
        local p = k - 1
        if isOp(p, ".") or isOp(p, ":") or isOp(p, "?.") then k = p - 1 else return k end
      elseif t == "op" and x == "]" then
        k = matchBack(k) - 1
        if isOp(k, "?.") then k = k - 1 end
      elseif t == "op" and (x == ")" or x == "}") then
        local j = matchBack(k)
        if endsComponent(j - 1) then k = j - 1
        elseif x == ")" then return j
        else bad(k, "cannot find the start of the expression") end
      elseif t == "str" then
        if endsComponent(k - 1) then k = k - 1 else return k end
      else
        bad(first, "cannot find the start of the expression")
      end
    end
  end

  local expr
  local function lambdaEnd(k) -- k at '|'; returns params (text), position of '->', last position of the body
    local j = k + 1
    local params = {}
    if typ(j) == "name" then
      params[#params + 1] = txt(j)
      j = j + 1
      while isOp(j, ",") do
        if typ(j + 1) ~= "name" then bad(j, "unsupported use of '|'") end
        params[#params + 1] = txt(j + 1)
        j = j + 2
      end
    end
    if not (isOp(j, "|") and isOp(j + 1, "->")) then bad(k, "unsupported use of '|'") end
    return table.concat(params, ", "), j + 1, expr(j + 2)
  end
  local function operand(k)
    if k > m then bad(m, "unexpected end of expression") end
    while isKw(k, "not") or isOp(k, "-") or isOp(k, "#") do k = k + 1 end
    if k > m then bad(m, "unexpected end of expression") end
    local t, x = typ(k), txt(k)
    local e
    if t == "num" or t == "str" or t == "name" or x == "nil" or x == "true" or x == "false" or x == "..." then e = k
    elseif x == "function" then e = skipFunction(k)
    elseif t == "op" and (x == "(" or x == "{") then e = matchForward(k)
    elseif t == "op" and x == "|" then
      local _, _, last = lambdaEnd(k)
      return last
    else bad(k, "unexpected '" .. x .. "' in expression") end
    while true do
      local n = e + 1
      if n > m then break end
      local nt, nx = typ(n), txt(n)
      if nt == "op" and (nx == "." or nx == "?.") then
        if typ(n + 1) == "name" then e = n + 1
        elseif nx == "?." and isOp(n + 1, "[") then e = matchForward(n + 1)
        else bad(n, "name expected after '" .. nx .. "'") end
      elseif nt == "op" and nx == "[" then e = matchForward(n)
      elseif nt == "op" and nx == ":" then
        if typ(n + 1) ~= "name" then bad(n, "name expected after ':'") end
        e = n + 1
      elseif nt == "op" and (nx == "(" or nx == "{") then e = matchForward(n)
      elseif nt == "str" then e = n
      else break end
    end
    return e
  end
  expr = function(k)
    local e = operand(k)
    while e + 1 <= m do
      local n = e + 1
      if (typ(n) == "op" and BINARY[txt(n)]) or isKw(n, "and") or isKw(n, "or") then e = operand(n + 1) else break end
    end
    return e
  end

  local function verbatim(a, b) return table.concat(X, "", a, b) end
  local function flat(a, b, k) -- text of tokens a..b without comments, white space squeezed (for a copy of an assignment target)
    local out = {}
    for i = a, b do
      if T[i] == "ws" then out[#out + 1] = " "
      elseif T[i] ~= "com" then
        if countLines(X[i]) > 0 then bad(k, "compound assignment target holds a multi-line string") end
        out[#out + 1] = X[i]
      end
    end
    return table.concat(out)
  end

  local edits = {}
  local function add(a, b, text, k, kind)
    -- keep line numbers: the new text holds as many line breaks as the tokens it replaces
    local missing = countLines(verbatim(a, b)) - countLines(text)
    if missing > 0 then text = text .. string.rep("\n", missing) end
    if missing < 0 then bad(k, "translation would add lines") end
    edits[#edits + 1] = { a = a, b = b, text = text, kind = kind }
  end

  -- loop stack for `continue`
  local stack, pendingLoops, depth, skipUntil = {}, {}, 0, 0
  for k = 1, m do
    local t, x = typ(k), txt(k)
    if k <= skipUntil then
      -- parameters of a lambda that was just translated
    elseif t == "op" then
      if COMPOUND[x] then
        local first = suffixStart(k - 1)
        for j = first, k - 1 do
          if isOp(j, "(") then bad(j, "compound assignment target holds a call, which would be evaluated twice") end
        end
        local last = expr(k + 1)
        local a, b = s[first], s[last]
        local lhs = verbatim(a, s[k - 1])
        add(a, b, lhs .. " = " .. flat(a, s[k - 1], k) .. " " .. COMPOUND[x] .. " (" .. verbatim(s[k] + 1, b) .. ")", k, "compound")
      elseif x == "?." then
        local first = suffixStart(k - 1)
        local nextTok = k + 1
        if not (typ(nextTok) == "name" or isOp(nextTok, "[")) then bad(k, "name or '[' expected after '?.'") end
        add(s[first], s[k], "(" .. verbatim(s[first], s[k - 1]) .. " or {})" .. (isOp(nextTok, "[") and "" or "."), k, "optional")
      elseif x == "|" then
        local params, arrow, last = lambdaEnd(k)
        add(s[k], s[last], "function(" .. params .. ") return " .. verbatim(s[arrow] + 1, s[last]) .. " end", k, "lambdas")
        skipUntil = arrow
      elseif x == "->" then
        -- only valid right after '|params|'; the lambda case above consumes it
        if not (isOp(k - 1, "|")) then bad(k, "unsupported use of '->'") end
      elseif OPENERS[x] then depth = depth + 1
      elseif CLOSERS[x] then depth = depth - 1 end
    elseif t == "kw" then
      if x == "for" or x == "while" then
        pendingLoops[#pendingLoops + 1] = depth
      elseif x == "do" then
        if #pendingLoops > 0 and pendingLoops[#pendingLoops] == depth then
          pendingLoops[#pendingLoops] = nil
          ids.n = ids.n + 1
          stack[#stack + 1] = { loop = true, id = ids.n }
        else
          stack[#stack + 1] = { kind = "do" }
        end
      elseif x == "repeat" then
        ids.n = ids.n + 1
        stack[#stack + 1] = { loop = true, id = ids.n, repeatLoop = true }
      elseif x == "if" then
        stack[#stack + 1] = { kind = "if" }
      elseif x == "function" then
        stack[#stack + 1] = { kind = "function" }
      elseif x == "end" or x == "until" then
        local top = stack[#stack]
        stack[#stack] = nil
        if not top then bad(k, "unexpected '" .. x .. "'") end
        if top.loop and top.used then
          add(s[k], s[k], "::__cont" .. top.id .. ":: " .. x, k)
        end
      end
    elseif t == "name" and x == "continue" then
      -- A bare name can only be a statement, so `continue` is one when it starts a statement: after the end of the
      -- previous one, and not followed by something that makes it an ordinary variable.
      local startsStatement = k == 1
      if k > 1 then
        local pt, px = typ(k - 1), txt(k - 1)
        startsStatement = pt == "name" or pt == "num" or pt == "str"
          or (pt == "kw" and (px == "then" or px == "do" or px == "else" or px == "end" or px == "repeat" or px == "break"
            or px == "nil" or px == "true" or px == "false"))
          or (pt == "op" and (px == ";" or px == ")" or px == "]" or px == "}" or px == "..."))
      end
      local nx = k < m and txt(k + 1) or ""
      local isStatement = startsStatement
        and not (nx == "=" or nx == "," or nx == "." or nx == "[" or nx == "(" or nx == ":" or nx == "{" or typ(k + 1) == "str")
      if isStatement then
        local target
        for j = #stack, 1, -1 do
          if stack[j].kind == "function" then break end
          if stack[j].loop then target = stack[j] break end
        end
        if not target then bad(k, "'continue' outside of a loop") end
        target.used = true
        add(s[k], s[k], "goto __cont" .. target.id, k, "continues")
      end
    end
  end
  return edits
end

-- Cheap test before the tokenizer: false when the text holds nothing `transform` rewrites: compound assignments
-- (`+=` `-=` `*=` `/=` `%=` `^=` `..=`), `?.`, `continue`, and the lambda `|a| -> expr` (which always has both `|` and
-- `->`). A trigger inside a string or comment is a false positive and only takes the full path. The translator test
-- checks every Lua file of the pinned commit against it: no file with something to rewrite may be skipped.

-- The word `continue` as PoB2 writes the statement: last on its line (also before a comment or `;`) or right before
-- the end of its block. The word inside a sentence of a description does not count; the largest skill data file has
-- it only there. A statement written another way would fail to compile, and the translator test would name the file.
local blockEnd = { ["end"] = true, ["else"] = true, ["elseif"] = true, ["until"] = true }
local function hasContinue(text)
  local find, sub, match = string.find, string.sub, string.match
  local init = 1
  while true do
    local a, b = find(text, "continue", init, true)
    if not a then return false end
    if not find(sub(text, a - 1, a - 1), "[%w_]") and not find(sub(text, b + 1, b + 1), "[%w_]") then
      if b == #text or find(text, "^[ \t]*[\r\n;]", b + 1) or find(text, "^[ \t]*%-%-", b + 1) then return true end
      if blockEnd[match(text, "^%s+(%a+)", b + 1) or ""] then return true end
    end
    init = b + 1
  end
end

-- Plain searches, each a fast scan in C (a pattern with a character class costs about 0.7 s over the 24 MB of PoB2).
local function precheck(text)
  local find = string.find
  return find(text, "+=", 1, true) or find(text, "-=", 1, true) or find(text, "*=", 1, true)
    or find(text, "/=", 1, true) or find(text, "%=", 1, true) or find(text, "^=", 1, true)
    or find(text, "..=", 1, true) or find(text, "?.", 1, true) or hasContinue(text)
    or (find(text, "|", 1, true) and find(text, "->", 1, true))
end
M.precheck = precheck

-- Returns the translated text and a table of counts: compound, optional, continues, lambdas.
function M.transform(text, chunk, skipPrecheck)
  chunk = chunk or "?"
  local stats = { compound = 0, optional = 0, continues = 0, lambdas = 0 }
  if not skipPrecheck and not precheck(text) then return text, stats end
  local ids = { n = 0 }
  local passes = 0
  while true do
    passes = passes + 1
    if passes > 100 then fail(chunk, 1, "translation does not settle") end
    local T, X, N = lex(text, chunk)
    local edits = findEdits(T, X, N, chunk, ids)
    if #edits == 0 then
      for i = 1, #T do
        local x = X[i]
        if T[i] == "op" and (COMPOUND[x] or x == "?." or x == "->" or x == "|") then
          fail(chunk, N[i], "translation left '" .. x .. "' behind")
        end
      end
      return text, stats
    end
    -- Outer edits first; one that overlaps an applied edit waits for the next pass.
    table.sort(edits, function(p, q) if p.a ~= q.a then return p.a < q.a end return p.b > q.b end)
    local out, last = {}, 0
    for _, e in ipairs(edits) do
      if e.a > last then
        out[#out + 1] = table.concat(X, "", last + 1, e.a - 1)
        out[#out + 1] = e.text
        last = e.b
        if e.kind then stats[e.kind] = stats[e.kind] + 1 end
      end
    end
    out[#out + 1] = table.concat(X, "", last + 1, #X)
    text = table.concat(out)
  end
end

M.lex = lex

-- Translates and compiles a source file as PoB2's loader does: byte order mark and `#` first line are dropped,
-- then the dialect is translated. `chunkname` is "@path". Returns the function, or nil and the error message.
function M.prepare(text)
  if text:sub(1, 3) == "\239\187\191" then text = text:sub(4) end
  if text:sub(1, 1) == "#" then text = "--" .. text end
  return text
end

-- Time spent so far in translating and in compiling (ms, summed over all files) and the number of files, for the
-- start-up measurement (api.lua `start`, `compileTimes`). The clock is the host's; without one the times stay 0.
local now = wasm_now or function() return 0 end
local print_ = print -- one line per compiled file tells the page the start makes progress (host.ts PROGRESS_LINE)
M.time = { translateMs = 0, compileMs = 0, files = 0, translated = 0, translatedBytes = 0 }

function M.compile(text, chunkname)
  local t0 = now()
  text = M.prepare(text)
  local out = text
  local ok = true
  if precheck(text) then -- only these files go through the tokenizer; the others are compiled as they are
    ok, out = pcall(M.transform, text, chunkname:sub(2), true)
    M.time.translated = M.time.translated + 1
    M.time.translatedBytes = M.time.translatedBytes + #text
  end
  local t1 = now()
  M.time.translateMs = M.time.translateMs + (t1 - t0)
  if not ok then return nil, out end
  local f, err = load(out, chunkname)
  M.time.compileMs = M.time.compileMs + (now() - t1)
  M.time.files = M.time.files + 1
  print_("@@progress@@")
  return f, err
end

return M
