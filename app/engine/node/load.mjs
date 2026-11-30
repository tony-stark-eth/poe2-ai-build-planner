// Shared by the Node scripts: starts the WebAssembly engine from the committed build in app/public/engine.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, join, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { createLuaEngine, POB_ROOT, startPob, writePobFiles, writeShims } from "../../src/engine/host.ts";

const here = dirname(fileURLToPath(import.meta.url));
export const APP = join(here, "..", "..");

export const sha256 = (data) => createHash("sha256").update(data).digest("hex");

export async function loadFactory() {
  const mod = await import(join(APP, "public", "engine", "lua.js"));
  return mod.default;
}

export function readShims() {
  const read = (name) => readFileSync(join(APP, "engine", "lua", name), "utf8");
  return {
    dialect: read("dialect.lua"),
    report: read("report.lua"),
    prelude: read("prelude.lua"),
    api: read("api.lua"),
  };
}

/** A bare engine with the shims in /engine (no PoB2). */
export async function bareEngine(onPrint, onAlive) {
  const engine = await createLuaEngine(await loadFactory(), onPrint, onAlive);
  writeShims(engine, readShims());
  return engine;
}

/**
 * PoB2 from a clone. With a manifest, only the files it lists are copied into the engine's memory file system, after
 * checking their sums (what the app does). Without one, the whole clone is mounted, so that a run shows
 * every file PoB2 opens.
 */
export async function pobEngine({ clone, manifest, onPrint, onAlive }) {
  const engine = await bareEngine(onPrint, onAlive);
  const FS = engine.module.FS;
  if (manifest) {
    const files = manifest.files.map((f) => {
      const data = new Uint8Array(readFileSync(join(clone, f.path)));
      if (data.byteLength !== f.size || sha256(data) !== f.sha256)
        throw new Error(`${f.path} differs from the manifest`);
      return [f.path, data];
    });
    writePobFiles(engine, files);
  } else {
    FS.mkdir(POB_ROOT);
    FS.mount(engine.module.NODEFS, { root: clone }, POB_ROOT);
  }
  const t0 = performance.now();
  const pob = startPob(engine);
  return { pob, engine, startSeconds: (performance.now() - t0) / 1000 };
}

/** Path as opened by PoB2 (relative to the working directory) to a path relative to the clone, or undefined. */
export function toRepoPath(p) {
  const full = posix.resolve(`${POB_ROOT}/src`, p);
  return full.startsWith(`${POB_ROOT}/`) ? full.slice(POB_ROOT.length + 1) : undefined;
}
