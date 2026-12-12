/// <reference lib="webworker" />
// The engine worker: Lua on WebAssembly with Path of Building 2 on top. See protocol.ts for the messages.
import api from "../../engine/lua/api.lua?raw";
import dialect from "../../engine/lua/dialect.lua?raw";
import prelude from "../../engine/lua/prelude.lua?raw";
import report from "../../engine/lua/report.lua?raw";
import {
  createLuaEngine,
  type LuaFactory,
  type PobEngine,
  startPob,
  writePobFiles,
  writeShims,
} from "./host";
import type { AliveMessage, Measure, Reply, Request, RequestMap, ResultMap, StepMessage } from "./protocol";

let pob: PobEngine | undefined;
/** True until the first loadBuild after the start: that one is measured for translating and compiling too. */
let firstLoad = false;

/** Tells the page the engine is still working (see AliveMessage); Lua calls it from inside a running command. */
function alive(): void {
  self.postMessage({ type: "alive" } satisfies AliveMessage);
}

/** Tells the page the start moved on (an AliveMessage with `progress`). */
function progress(): void {
  self.postMessage({ type: "alive", progress: true } satisfies AliveMessage);
}

/** Tells the page which step of a running command the engine is at (see StepMessage). */
function step(s: Omit<StepMessage, "type">): void {
  self.postMessage({ type: "step", ...s } satisfies StepMessage);
}

/** lua.js and lua.wasm are plain files in public/engine; they are loaded at run time, not bundled. */
async function loadFactory(): Promise<LuaFactory> {
  const url = new URL(`${import.meta.env.BASE_URL}engine/lua.js`, self.location.href).href;
  const module = (await import(/* @vite-ignore */ url)) as { default: LuaFactory };
  return module.default;
}

async function init(req: RequestMap["init"]): Promise<ResultMap["init"]> {
  const t0 = performance.now();
  const engine = await createLuaEngine(await loadFactory(), undefined, alive, step, progress);
  progress();
  const instantiateMs = performance.now() - t0;
  const t1 = performance.now();
  writeShims(engine, { api, dialect, prelude, report });
  writePobFiles(engine, req.files);
  progress();
  const writeMs = performance.now() - t1;
  pob = startPob(engine);
  firstLoad = true;
  return {
    instantiateMs,
    startupMs: performance.now() - t1,
    writeMs,
    luaStartMs: pob.startMs,
    translateMs: pob.startTimes.translateMs,
    compileMs: pob.startTimes.compileMs,
    luaFiles: pob.startTimes.files,
    luaTranslated: pob.startTimes.translated,
    luaTranslatedBytes: pob.startTimes.translatedBytes,
    memoryBytes: engine.memoryBytes(),
    luaKb: engine.luaKb(),
  };
}

function ready(): PobEngine {
  if (!pob) throw new Error("The engine is not started");
  return pob;
}

/** Runs a command and adds time and memory to its result. */
function measured<T extends object>(run: (p: PobEngine) => T): T & Measure {
  const p = ready();
  const before = firstLoad ? p.compileTimes() : undefined;
  firstLoad = false;
  const t0 = performance.now();
  const result = run(p);
  const calcMs = performance.now() - t0;
  const after = before && p.compileTimes();
  return {
    ...result,
    calcMs,
    memoryBytes: p.engine.memoryBytes(),
    luaKb: p.engine.luaKb(),
    ...(before &&
      after && {
        compile: {
          translateMs: after.translateMs - before.translateMs,
          compileMs: after.compileMs - before.compileMs,
          files: after.files - before.files,
          translated: after.translated - before.translated,
        },
      }),
  };
}

async function handle(req: Request): Promise<Reply> {
  switch (req.type) {
    case "init":
      return { id: req.id, ok: true, type: "init", result: await init(req) };
    case "loadBuild":
      return {
        id: req.id,
        ok: true,
        type: "loadBuild",
        result: measured((p) => ({ build: p.loadBuild(req.xml) })),
      };
    case "listSkills":
      return {
        id: req.id,
        ok: true,
        type: "listSkills",
        result: measured((p) => ({ skills: p.listSkills() })),
      };
    case "usableSkills":
      return {
        id: req.id,
        ok: true,
        type: "usableSkills",
        result: measured((p) => ({ ids: p.usableSkills(req.ids) })),
      };
    case "listUniques":
      return {
        id: req.id,
        ok: true,
        type: "listUniques",
        result: measured((p) => p.listUniques(req.slots)),
      };
    case "rankUniques":
      return {
        id: req.id,
        ok: true,
        type: "rankUniques",
        result: measured((p) => p.rankUniques({ slots: req.slots, offset: req.offset, limit: req.limit })),
      };
    case "measureWorn":
      return {
        id: req.id,
        ok: true,
        type: "measureWorn",
        result: measured((p) => p.measureWorn({ candidates: req.candidates, tier: req.tier })),
      };
    case "checkItem":
      return {
        id: req.id,
        ok: true,
        type: "checkItem",
        result: measured((p) => ({ check: p.checkItem({ text: req.text, slot: req.slot }) })),
      };
    case "rules":
      return { id: req.id, ok: true, type: "rules", result: measured((p) => ({ text: p.rules() })) };
    case "treeNodeIds":
      return {
        id: req.id,
        ok: true,
        type: "treeNodeIds",
        result: measured((p) => ({ text: p.treeNodeIds(req.version) })),
      };
    case "classVariants":
      return {
        id: req.id,
        ok: true,
        type: "classVariants",
        result: measured((p) => ({ text: p.classVariants(req.version) })),
      };
    case "convertBuildXml":
      return {
        id: req.id,
        ok: true,
        type: "convertBuildXml",
        result: measured((p) => ({ conversion: p.convertBuildXml(req.xml, req.to) })),
      };
    case "skillRules":
      return {
        id: req.id,
        ok: true,
        type: "skillRules",
        result: measured((p) => ({ text: p.skillRules(req.skill) })),
      };
    case "createBuild": {
      const { id: _id, type: _type, ...request } = req;
      return {
        id: req.id,
        ok: true,
        type: "createBuild",
        result: measured((p) => ({ build: p.createBuild(request) })),
      };
    }
    case "setGearTier":
      return {
        id: req.id,
        ok: true,
        type: "setGearTier",
        result: measured((p) => ({ build: p.setGearTier(req.tier) })),
      };
    case "checkpoint": {
      const { id: _id, type: _type, ...request } = req;
      return {
        id: req.id,
        ok: true,
        type: "checkpoint",
        result: measured((p) => ({ build: p.checkpoint(request) })),
      };
    }
    case "setSupports":
      return {
        id: req.id,
        ok: true,
        type: "setSupports",
        result: measured((p) => ({
          build: p.setSupports(req.exclude, req.onlyIfBetter, req.supportsExcluded),
        })),
      };
    case "setCompanions":
      return {
        id: req.id,
        ok: true,
        type: "setCompanions",
        result: measured((p) => ({ build: p.setCompanions(req.exclude) })),
      };
    case "setTree":
      return { id: req.id, ok: true, type: "setTree", result: measured((p) => p.setTree(req.tree)) };
    case "setMainSkill":
      return {
        id: req.id,
        ok: true,
        type: "setMainSkill",
        result: measured((p) => ({ stats: p.setMainSkill(req.index) })),
      };
    case "exportBuild":
      return {
        id: req.id,
        ok: true,
        type: "exportBuild",
        result: measured((p) => ({ xml: p.exportBuild() })),
      };
    case "evaluate":
      return {
        id: req.id,
        ok: true,
        type: "evaluate",
        result: measured((p) => ({
          stats: p.evaluate({
            add: req.add,
            remove: req.remove,
            ...(req.attributes && { attributes: req.attributes }),
          }),
        })),
      };
    case "evaluateMany":
      return {
        id: req.id,
        ok: true,
        type: "evaluateMany",
        result: measured((p) => p.evaluateMany(req.candidates)),
      };
    case "uncounted":
      return { id: req.id, ok: true, type: "uncounted", result: measured((p) => p.uncounted()) };
    case "exportGameFile":
      return {
        id: req.id,
        ok: true,
        type: "exportGameFile",
        result: measured((p) => p.exportGameFile(req.name)),
      };
    case "powerGroups":
      return { id: req.id, ok: true, type: "powerGroups", result: measured((p) => p.powerGroups()) };
    case "nodePower":
      return {
        id: req.id,
        ok: true,
        type: "nodePower",
        result: measured((p) => p.nodePower(req.stat, req.nodeIds, req.attributes)),
      };
  }
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const req = event.data;
  let reply: Reply;
  try {
    reply = await handle(req);
  } catch (e) {
    reply = { id: req.id, ok: false, type: req.type, error: e instanceof Error ? e.message : String(e) };
  }
  self.postMessage(reply);
};
