import { sha256Hex } from "./files";

/** The Lua files of the engine itself (`app/engine/lua`) that the app loads, as text, by file name. */
export type EngineFiles = Readonly<Record<string, string>>;

/**
 * The id of the engine code: the first 16 hex characters of the SHA-256 over the names and contents of our own Lua files,
 * in the order of their names (same pattern as `rulesIdOf`). Path of Building 2's own files are not in it: the pinned commit
 * names those. The same files give the same id.
 */
export async function engineIdOf(files: EngineFiles): Promise<string> {
  const text = Object.keys(files)
    .sort()
    .map((name) => `${name}\n${files[name]}\n`)
    .join("\u0000");
  return (await sha256Hex(new TextEncoder().encode(text))).slice(0, 16);
}

let cached: Promise<string> | null = null;
let known: string | null = null;

/** The id of the engine code the app ships; computed once, from the same files the engine's worker loads. */
export function loadEngineId(): Promise<string> {
  cached ??= (async () => {
    const [api, dialect, prelude, report] = await Promise.all([
      import("../../engine/lua/api.lua?raw"),
      import("../../engine/lua/dialect.lua?raw"),
      import("../../engine/lua/prelude.lua?raw"),
      import("../../engine/lua/report.lua?raw"),
    ]);
    const id = await engineIdOf({
      "api.lua": api.default,
      "dialect.lua": dialect.default,
      "prelude.lua": prelude.default,
      "report.lua": report.default,
    });
    known = id;
    return id;
  })();
  return cached;
}

/** The id when it has been computed already (the app starts it at launch), else null. */
export const engineIdNow = (): string | null => known;

/**
 * The key the pool keeps its list of usable skills under: the pinned PoB2 commit and the engine id. The scan runs in
 * `api.lua`, which ships with the app, while the store outlives an update, so the commit alone would serve an old list.
 */
export const usableCacheKey = (commit: string, engineId: string): string => `${commit}:${engineId}`;
