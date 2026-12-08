-- Correctly rounded math.sin, math.cos and math.atan2 for the exporter.
--
-- LuaJIT calls the C library for these. The image runs on musl, whose sin,
-- cos and atan2 are sometimes one unit in the last place off; the Windows
-- runtime PoB2's exporter normally runs on (like glibc) gave the correctly
-- rounded value in every case Scripts/passivetree.lua meets, and the
-- difference reached tree.lua: one ascendancy group's position printed as
-- 949.9556992497 instead of 949.95569924971 (0.5 files, PoB2 601768bd1).
--
-- This module takes the C library's value as a first guess and returns the
-- double nearest to the true value, computed in double-double arithmetic
-- (about 32 significant digits): sin and cos by reduction to [-pi/4, pi/4] and
-- their series, atan2 by one Newton step on the guess. Inputs outside the
-- range it is written for (|x| > 1e5, not finite) keep the C library's value.

local floor, abs = math.floor, math.abs
local libSin, libCos, libAtan2 = math.sin, math.cos, math.atan2

local mathfix = {}

-- double-double helpers (x86-64 LuaJIT: SSE2 doubles, no fused multiply-add)
local function twoSum(a, b)
	local s = a + b
	local bb = s - a
	return s, (a - (s - bb)) + (b - bb)
end

local function quickTwoSum(a, b)
	local s = a + b
	return s, b - (s - a)
end

local SPLITTER = 134217729 -- 2^27 + 1
local function split(a)
	local c = SPLITTER * a
	local hi = c - (c - a)
	return hi, a - hi
end

local function twoProd(a, b)
	local p = a * b
	local ah, al = split(a)
	local bh, bl = split(b)
	return p, ((ah * bh - p) + ah * bl + al * bh) + al * bl
end

local function ddAdd(ah, al, bh, bl)
	local s, e = twoSum(ah, bh)
	local t, f = twoSum(al, bl)
	e = e + t
	s, e = quickTwoSum(s, e)
	e = e + f
	return quickTwoSum(s, e)
end

local function ddMul(ah, al, bh, bl)
	local p, e = twoProd(ah, bh)
	e = e + (ah * bl + al * bh)
	return quickTwoSum(p, e)
end

local function ddDivD(ah, al, d)
	local q1 = ah / d
	local p, e = twoProd(q1, d)
	local s, f = twoSum(ah, -p)
	f = f - e + al
	local q2 = (s + f) / d
	return quickTwoSum(q1, q2)
end

-- pi/2 in three parts
local PIO2_1 = 1.5707963267948966
local PIO2_2 = 6.123233995736766e-17
local PIO2_3 = -1.4973849048591698e-33

-- sin and cos of a double-double r with |r| <= pi/4, by their series.
local function sinCosSeries(rh, rl)
	local r2h, r2l = ddMul(rh, rl, rh, rl)
	-- sin: r - r^3/3! + ...
	local sh, sl = rh, rl
	local th, tl = rh, rl
	local n = 1
	while true do
		th, tl = ddMul(th, tl, r2h, r2l)
		th, tl = ddDivD(th, tl, (n + 1) * (n + 2))
		th, tl = -th, -tl
		sh, sl = ddAdd(sh, sl, th, tl)
		n = n + 2
		if abs(th) < 1e-36 then
			break
		end
	end
	-- cos: 1 - r^2/2! + ...
	local ch, cl = 1, 0
	th, tl = 1, 0
	n = 0
	while true do
		th, tl = ddMul(th, tl, r2h, r2l)
		th, tl = ddDivD(th, tl, (n + 1) * (n + 2))
		th, tl = -th, -tl
		ch, cl = ddAdd(ch, cl, th, tl)
		n = n + 2
		if abs(th) < 1e-36 then
			break
		end
	end
	return sh, sl, ch, cl
end

-- sin(x) and cos(x) of a double as double-doubles.
local function ddSinCos(x)
	local k = floor(x / PIO2_1 + 0.5)
	local ph, pl = twoProd(k, PIO2_1)
	local rh, rl = ddAdd(x, 0, -ph, -pl)
	ph, pl = twoProd(k, PIO2_2)
	rh, rl = ddAdd(rh, rl, -ph, -pl)
	rh, rl = ddAdd(rh, rl, -k * PIO2_3, 0)
	local sh, sl, ch, cl = sinCosSeries(rh, rl)
	local q = k % 4
	if q == 0 then
		return sh, sl, ch, cl
	elseif q == 1 then
		return ch, cl, -sh, -sl
	elseif q == 2 then
		return -sh, -sl, -ch, -cl
	else
		return -ch, -cl, sh, sl
	end
end

local function usable(x)
	return x == x and abs(x) <= 1e5
end

function mathfix.sin(x)
	if not usable(x) or x == 0 then
		return libSin(x)
	end
	local sh = ddSinCos(x)
	return sh
end

function mathfix.cos(x)
	if not usable(x) then
		return libCos(x)
	end
	local _, _, ch = ddSinCos(x)
	return ch
end

-- One Newton step on f(t) = y cos t - x sin t from the C library's value.
function mathfix.atan2(y, x)
	local t = libAtan2(y, x)
	if not usable(x) or not usable(y) or x == 0 or y == 0 then
		return t
	end
	local sh, sl, ch, cl = ddSinCos(t)
	local ah, al = ddMul(ch, cl, y, 0)
	local bh, bl = ddMul(sh, sl, x, 0)
	local fh, fl = ddAdd(ah, al, -bh, -bl)
	local g = x * ch + y * sh
	local rh = ddAdd(t, 0, (fh + fl) / g, 0)
	return rh
end

function mathfix.install()
	math.sin = mathfix.sin
	math.cos = mathfix.cos
	math.atan2 = mathfix.atan2
end

return mathfix
