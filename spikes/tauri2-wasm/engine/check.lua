-- Engine-independent correctness probe: load the realistic build, print the ten headline numbers.
package.path = "../runtime/lua/?.lua;../runtime/lua/?/init.lua;" .. package.path
dofile("HeadlessWrapper.lua")
local f = assert(io.open("/spike/sample-build-realistic.xml", "r")); local xml = f:read("*a"); f:close()
loadBuildFromXML(xml, "bench")
build.buildFlag = true; runCallback("OnFrame")
local o = build.calcsTab.mainOutput
for _, k in ipairs { "TotalDPS", "AverageDamage", "Life", "Mana", "EnergyShield", "Evasion", "Armour", "Str", "Dex", "Int" } do
  print(string.format("CHECK %s=%.17g", k, o[k] or 0 / 0))
end
