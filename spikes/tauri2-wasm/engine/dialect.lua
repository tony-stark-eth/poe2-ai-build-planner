-- In-memory source rewriting for PoB2's Lua dialect (LuaJIT test-image extensions that PUC Lua lacks):
--   a += b, a -= b, a ..= b, ...   ->  a = a + (b)
--   a?.b / a?.[k]                  ->  (a or {}).b / (a or {})[k]
--   |a, b| -> expr                 ->  function(a, b) return expr end (expr ends at an unbalanced ) } or , or EOL)
--   `continue` statement           ->  goto <label>, label inserted before the enclosing loop's `end`
-- Line numbers are preserved. The PoB2 clone on disk is never modified.
local M = { compound = 0, optional = 0, continues = 0, lambdas = 0 }
local OPS = { "..", "+", "-", "*", "/", "%", "^" }

local function rewriteCompound(line)
  for _, op in ipairs(OPS) do
    local a, b = line:find(" " .. op:gsub("%p", "%%%0") .. "= ")
    if a then
      local head, rest = line:sub(1, a - 1), line:sub(b + 1)
      local lhs = head:match("([%a_][%w_%.%[%]:\"']*)$")
      if lhs then
        local rhs, tail = rest, ""
        local ka = rest:find(" elseif ", 1, true) or rest:find(" else ", 1, true) or rest:find(" end", 1, true)
        if ka then rhs, tail = rest:sub(1, ka - 1), rest:sub(ka) end
        M.compound = M.compound + 1
        return rewriteCompound(head .. " = " .. lhs .. " " .. op .. " (" .. rhs .. ")" .. tail)
      end
    end
  end
  return line
end

local function rewriteOptional(line)
  if not line:find("?.", 1, true) then return line end
  local n
  line, n = line:gsub("([%a_][%w_%.]*)%?%.%[", "(%1 or {})[")
  M.optional = M.optional + n
  line, n = line:gsub("([%a_][%w_%.]*)%?%.", "(%1 or {}).")
  M.optional = M.optional + n
  return line
end

local function rewriteLambda(line)
  local a, b, args = line:find("|([%w_,%s]*)|%s*%->%s*")
  if not a then return line end
  local depth, j = 0, b + 1
  while j <= #line do
    local c = line:sub(j, j)
    if c == "(" or c == "{" or c == "[" then depth = depth + 1
    elseif c == ")" or c == "}" or c == "]" then if depth == 0 then break end depth = depth - 1
    elseif c == "," and depth == 0 then break end
    j = j + 1
  end
  M.lambdas = M.lambdas + 1
  return rewriteLambda(line:sub(1, a - 1) .. "function(" .. args .. ") return " .. line:sub(b + 1, j - 1):gsub("%s+$", "") .. " end" .. line:sub(j))
end

-- Loop tracker for `continue`: only run on files that contain such a statement.
local function rewriteContinue(lines)
  local stack, uid, used = {}, 0, {}
  for i, line in ipairs(lines) do
    local code = line:gsub("%-%-.*$", ""):gsub('"[^"]*"', function(m) return (" "):rep(#m) end):gsub("'[^']*'", function(m) return (" "):rep(#m) end)
    local out, last, pendingLoop = {}, 1, false
    for s, word, e in code:gmatch("()([%a_][%w_]*)()") do
      local prev = code:sub(s - 1, s - 1)
      local before = code:sub(1, s - 1)
      if prev ~= "." and prev ~= ":" and not before:find("goto%s+$") and not before:find("::%s*$") then
        if word == "for" or word == "while" then pendingLoop = true
        elseif word == "do" then
          if pendingLoop then uid = uid + 1; stack[#stack + 1] = { loop = true, id = uid } else stack[#stack + 1] = {} end
          pendingLoop = false
        elseif word == "if" or word == "function" or word == "repeat" then stack[#stack + 1] = {}
        elseif word == "until" then stack[#stack] = nil
        elseif word == "end" then
          local top = stack[#stack]; stack[#stack] = nil
          if top and top.loop and used[top.id] then
            out[#out + 1] = line:sub(last, s - 1) .. "::cont" .. top.id .. ":: "; last = s
          end
        elseif word == "continue" then
          for k = #stack, 1, -1 do
            if stack[k].loop then
              used[stack[k].id] = true; M.continues = M.continues + 1
              out[#out + 1] = line:sub(last, s - 1) .. "goto cont" .. stack[k].id; last = e
              break
            end
          end
        end
      end
    end
    out[#out + 1] = line:sub(last)
    lines[i] = table.concat(out)
  end
  return lines
end

function M.transform(text)
  local hasCompound = text:find(" [%+%-%*/%%%^]= ") or text:find(" %.%.= ")
  local hasOpt = text:find("?.", 1, true)
  local hasLambda = text:find("%->")
  local hasCont = text:find("%f[%w_]continue%f[^%w_]")
  if not (hasCompound or hasOpt or hasCont or hasLambda) then return text end
  local lines = {}
  for line in (text .. "\n"):gmatch("(.-)\r?\n") do lines[#lines + 1] = line end
  if hasCont then lines = rewriteContinue(lines) end
  for i, line in ipairs(lines) do
    if not line:find("^%s*%-%-") then
      if hasCompound then line = rewriteCompound(line) end
      if hasOpt then line = rewriteOptional(line) end
      if hasLambda then line = rewriteLambda(line) end
      lines[i] = line
    end
  end
  return table.concat(lines, "\n")
end
return M
