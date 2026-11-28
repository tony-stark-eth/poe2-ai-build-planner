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
import type { Reply, Request, RequestMap, ResultMap } from "./protocol";

let pob: PobEngine | undefined;

/** lua.js and lua.wasm are plain files in public/engine; they are loaded at run time, not bundled. */
async function loadFactory(): Promise<LuaFactory> {
  const url = new URL(`${import.meta.env.BASE_URL}engine/lua.js`, self.location.href).href;
  const module = (await import(/* @vite-ignore */ url)) as { default: LuaFactory };
  return module.default;
}

async function init(req: RequestMap["init"]): Promise<ResultMap["init"]> {
  const t0 = performance.now();
  const engine = await createLuaEngine(await loadFactory());
  const instantiateMs = performance.now() - t0;
  const t1 = performance.now();
  writeShims(engine, { api, dialect, prelude, report });
  writePobFiles(engine, req.files);
  pob = startPob(engine);
  return {
    instantiateMs,
    startupMs: performance.now() - t1,
    luaStartMs: pob.startMs,
    memoryBytes: engine.memoryBytes(),
    luaKb: engine.luaKb(),
  };
}

function loadBuild(req: RequestMap["loadBuild"]): ResultMap["loadBuild"] {
  if (!pob) throw new Error("The engine is not started");
  const t0 = performance.now();
  const numbers = pob.loadBuild(req.xml);
  return {
    numbers,
    calcMs: performance.now() - t0,
    memoryBytes: pob.engine.memoryBytes(),
    luaKb: pob.engine.luaKb(),
  };
}

self.onmessage = async (event: MessageEvent<Request>) => {
  const req = event.data;
  let reply: Reply;
  try {
    reply =
      req.type === "init"
        ? { id: req.id, ok: true, type: "init", result: await init(req) }
        : { id: req.id, ok: true, type: "loadBuild", result: loadBuild(req) };
  } catch (e) {
    reply = { id: req.id, ok: false, type: req.type, error: e instanceof Error ? e.message : String(e) };
  }
  self.postMessage(reply);
};
