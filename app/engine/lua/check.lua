-- Reference run under LuaJIT (the PoB2 test image): the same build, the same numbers, printed with report.lua.
-- Working directory <pob2>/src, XML=<path of the build file>, report.lua next to this file in /engine.
package.path = "../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
local report = dofile("/engine/report.lua")
dofile("HeadlessWrapper.lua")
local f = assert(io.open(assert(os.getenv("XML"), "XML is not set"), "r"))
local xml = f:read("*a")
f:close()
loadBuildFromXML(xml, "engine")
build.buildFlag = true
runCallback("OnFrame")
print(report.lines(build.calcsTab.mainOutput))
