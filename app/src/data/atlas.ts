/**
 * Atlas files of the export (`assets/<name>.json` and the sheet image next to it), downloaded at
 * run time like the tree data and kept in the app store for offline use. Nothing of it is in
 * the repository.
 *
 * Format: TexturePacker "JSON hash": `frames` maps a key to `{ frame: { x, y, w, h } }` in sheet
 * pixels, `meta.image` names the sheet, `meta.scale` is the sheet's scale (0.5 in export 0.5.5:
 * the sheet is half the drawn size).
 */
import { appStore, type KeyValueStore } from "./kv";
import { assetsUrl, TREE_SOURCE, type TreeSource } from "./sources";

export interface AtlasFrame {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface AtlasData {
  readonly frames: ReadonlyMap<string, AtlasFrame>;
  readonly image: string;
  /** Drawn size = sheet size / scale. */
  readonly scale: number;
}

export interface Atlas {
  readonly data: AtlasData;
  readonly image: Blob;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

export function parseAtlas(raw: unknown): AtlasData {
  if (!isObject(raw) || !isObject(raw.frames) || !isObject(raw.meta)) {
    throw new Error("Atlas is not in the expected format: frames or meta missing.");
  }
  const frames = new Map<string, AtlasFrame>();
  for (const [key, value] of Object.entries(raw.frames)) {
    const f = isObject(value) ? value.frame : undefined;
    if (!isObject(f)) continue;
    const { x, y, w, h } = f;
    if ([x, y, w, h].every((n) => typeof n === "number" && Number.isFinite(n))) {
      frames.set(key, { x: x as number, y: y as number, w: w as number, h: h as number });
    }
  }
  const image = typeof raw.meta.image === "string" ? raw.meta.image : "";
  if (image === "" || image.includes("/") || image.includes("..")) {
    throw new Error("Atlas is not in the expected format: meta.image is not a file name.");
  }
  const scale = Number(raw.meta.scale ?? 1);
  return { frames, image, scale: Number.isFinite(scale) && scale > 0 ? scale : 1 };
}

interface StoredAtlas {
  json: unknown;
  image: Blob;
}

export interface AtlasOptions {
  source?: TreeSource;
  store?: KeyValueStore;
  fetch?: typeof fetch;
}

/** Downloads an atlas; falls back to the stored copy. Rejects when neither works. */
export async function loadAtlas(name: string, options: AtlasOptions = {}): Promise<Atlas> {
  const source = options.source ?? TREE_SOURCE;
  const store = options.store ?? appStore();
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  const key = `atlas:${source.commit}:${name}`;
  const base = assetsUrl(source);
  try {
    const jsonResponse = await doFetch(`${base}${name}.json`);
    if (!jsonResponse.ok) throw new Error(`HTTP ${jsonResponse.status}`);
    const json: unknown = await jsonResponse.json();
    const data = parseAtlas(json);
    const imageResponse = await doFetch(`${base}${data.image}`);
    if (!imageResponse.ok) throw new Error(`HTTP ${imageResponse.status}`);
    const image = await imageResponse.blob();
    await store.put(key, { json, image } satisfies StoredAtlas);
    return { data, image };
  } catch (networkError) {
    const stored = await store.get<StoredAtlas>(key);
    if (stored) return { data: parseAtlas(stored.json), image: stored.image };
    throw networkError;
  }
}
