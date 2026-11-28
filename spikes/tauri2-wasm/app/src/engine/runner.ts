// Runs PoB2 on the Lua-in-Wasm engine. Environment independent (browser worker or Node): the caller supplies the
// emscripten factory, the files to bundle, and a fetchFile() that returns file bytes (HTTP in the app, disk in tests).
export interface Manifest { commit: string; repo: string; files: string[]; placeholders: string[]; }
export interface Assets { prelude: string; dialect: string; webbench: string; sampleXml: string; }
export interface EngineResult {
  downloadSeconds: number; downloadMB: number; files: number; placeholders: number;
  instantiateSeconds: number; startupSeconds: number; loadBuildMs: number;
  recalcMedianMs: number; stepMedianMs: number; n: number; warmup: number;
  wasmHeapAfterStartupMB: number; wasmHeapEndMB: number; luaAfterStartupMB: number; luaEndMB: number;
  check: Record<string, number>; log: string[]; fileList?: string[];
}
export interface RunOptions {
  createLua: (mod: Record<string, unknown>) => Promise<any>;
  assets: Assets; manifest: Manifest;
  fetchFile: (repoPath: string) => Promise<Uint8Array>;
  onProgress?: (msg: string) => void;
  concurrency?: number; iter?: number; warmup?: number; listFiles?: boolean;
}

export async function runEngine(o: RunOptions): Promise<EngineResult> {
  const say = o.onProgress ?? (() => {});
  const log: string[] = [];
  const bench: Record<string, string> = {};
  const fileList: string[] = [];
  const onLine = (line: string) => {
    if (line.startsWith("BENCH ")) { const i = line.indexOf("="); bench[line.slice(6, i)] = line.slice(i + 1); }
    else if (line.startsWith("FILE ")) fileList.push(line.slice(5));
    else if (!line.startsWith("missing node")) log.push(line);
  };

  say("instantiating Wasm");
  const t0 = performance.now();
  const M = await o.createLua({ noInitialRun: true, print: onLine, printErr: (l: string) => log.push("ERR " + l) });
  const instantiateSeconds = (performance.now() - t0) / 1000;
  const FS = M.FS;
  const made = new Set<string>();
  const mkdirp = (dir: string) => {
    if (made.has(dir)) return;
    let cur = "";
    for (const part of dir.split("/").filter(Boolean)) { cur += "/" + part; if (!made.has(cur)) { try { FS.mkdir(cur); } catch { /* exists */ } made.add(cur); } }
  };
  const put = (path: string, data: Uint8Array | string) => { mkdirp(path.slice(0, path.lastIndexOf("/"))); FS.writeFile(path, data); };

  const files = o.manifest.files;
  let done = 0, bytes = 0, next = 0;
  const td = performance.now();
  const worker = async () => {
    while (next < files.length) {
      const p = files[next++];
      const data = await o.fetchFile(p);
      bytes += data.byteLength; put("/pob/" + p, data); done++;
      if (done % 10 === 0 || done === files.length) say(`downloaded ${done}/${files.length} files, ${(bytes / 1048576).toFixed(1)} MB`);
    }
  };
  await Promise.all(Array.from({ length: o.concurrency ?? 8 }, worker));
  const downloadSeconds = (performance.now() - td) / 1000;
  for (const p of o.manifest.placeholders) put("/pob/" + p, new Uint8Array(0));

  put("/engine/prelude.lua", o.assets.prelude);
  put("/engine/dialect.lua", o.assets.dialect);
  put("/engine/webbench.lua", o.assets.webbench);
  put("/spike/sample-build-realistic.xml", o.assets.sampleXml);
  FS.chdir("/pob/src");

  const iter = o.iter ?? 30, warmup = o.warmup ?? 5;
  say(`running Lua benchmark (start-up, then ${warmup} warm-up + ${iter} samples)`);
  await new Promise((r) => setTimeout(r, 50)); // let the UI paint before the long synchronous run
  try { M.callMain(["/engine/webbench.lua", String(iter), String(warmup), o.listFiles ? "1" : ""]); }
  catch (e) { log.push("EXC " + String(e)); }
  if (bench.done !== "1") throw new Error("benchmark did not finish: " + log.slice(-6).join(" | "));

  const check: Record<string, number> = {};
  for (const kv of (bench.check ?? "").split(" ")) { const [k, v] = kv.split("="); if (k) check[k] = Number(v); }
  const num = (k: string) => Number(bench[k]);
  return {
    downloadSeconds, downloadMB: bytes / 1048576, files: files.length, placeholders: o.manifest.placeholders.length,
    instantiateSeconds, startupSeconds: num("startup_ms") / 1000, loadBuildMs: num("load_build_ms"),
    recalcMedianMs: num("recalc_median_ms"), stepMedianMs: num("step_median_ms"), n: num("n"), warmup,
    wasmHeapAfterStartupMB: num("heap_after_startup_mb"), wasmHeapEndMB: num("heap_end_mb"),
    luaAfterStartupMB: num("lua_after_startup_mb"), luaEndMB: num("lua_end_mb"),
    check, log: log.slice(-20), fileList: o.listFiles ? fileList : undefined,
  };
}

export function formatResult(r: EngineResult): string {
  return [
    "--- engine benchmark (PoB2 on Lua 5.2 / Wasm, worker) ---",
    `download: ${r.downloadSeconds.toFixed(1)} s, ${r.downloadMB.toFixed(1)} MB (${r.files} files, +${r.placeholders} empty placeholders)`,
    `wasm instantiate: ${r.instantiateSeconds.toFixed(2)} s`,
    `engine start-up: ${r.startupSeconds.toFixed(2)} s (build load + first calc ${r.loadBuildMs.toFixed(0)} ms)`,
    `recalculation median: ${r.recalcMedianMs.toFixed(1)} ms (n=${r.n}, ${r.warmup} warm-up)`,
    `search step median: ${r.stepMedianMs.toFixed(1)} ms (n=${r.n}, ${r.warmup} warm-up)`,
    `wasm heap: ${r.wasmHeapAfterStartupMB.toFixed(0)} MB after start-up, ${r.wasmHeapEndMB.toFixed(0)} MB at end (Lua ${r.luaAfterStartupMB.toFixed(0)} -> ${r.luaEndMB.toFixed(0)} MB)`,
    `check: TotalDPS=${r.check.TotalDPS} (expect 998.97) Life=${r.check.Life} (expect 1598) ${Math.abs(r.check.TotalDPS - 998.97) < 0.01 && r.check.Life === 1598 ? "OK" : "MISMATCH"}`,
  ].join("\n");
}
