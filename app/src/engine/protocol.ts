// Messages between the main thread and an engine worker. Every request carries an id; the reply repeats it.

/** Headline numbers of a build; null where PoB2 gave none. */
export type BuildNumbers = Record<string, number | null>;

export interface RequestMap {
  /** Starts PoB2. `files` are the manifest's files, path relative to the PoB2 root, loaded by files.ts. */
  init: { files: Array<[string, Uint8Array]> };
  /** Loads a build (PoB2 XML) and calculates it. */
  loadBuild: { xml: string };
}

export interface ResultMap {
  init: {
    /** Time to load and start the WebAssembly module, ms. */
    instantiateMs: number;
    /** From the first byte written to the file system until PoB2 is ready, ms. */
    startupMs: number;
    /** Time PoB2's own start-up took inside Lua, ms. */
    luaStartMs: number;
    /** Size of the WebAssembly memory, bytes. */
    memoryBytes: number;
    luaKb: number;
  };
  loadBuild: {
    numbers: BuildNumbers;
    /** Time for loading and calculating the build, ms. */
    calcMs: number;
    memoryBytes: number;
    luaKb: number;
  };
}

export type RequestType = keyof RequestMap;

export type Request = { [K in RequestType]: { id: number; type: K } & RequestMap[K] }[RequestType];

export type Reply =
  | { [K in RequestType]: { id: number; ok: true; type: K; result: ResultMap[K] } }[RequestType]
  | { id: number; ok: false; type: RequestType; error: string };
