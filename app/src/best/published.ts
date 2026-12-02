// Best builds calculated in advance. A workflow runs the fixed rule per class and publishes one JSON file per key on GitHub
// Pages (plan `docs/plan/M6-vorab.md`); the app asks for the file before it calculates, checks it and keeps it in its own
// store, so that `runBest` finds a finished result. Whatever is wrong with the file or the network, the answer is "not
// there" and the run goes on as it always did. The file name is shared by the app and the workflow.
import { readStandIn } from "../engine/stand-in-cache";
import { type BestExpect, type BestResult, type BestStore, finalKey, type Snapshot } from "./run";
import { isUniquesVersion, uniquesRowKey } from "./uniques";

export const PUBLISHED_BASE = "https://tony-stark-eth.github.io/poe2-ai-build-planner/best";

/** The time the app waits for a published file before it calculates itself. */
export const PUBLISHED_TIMEOUT_MS = 8_000;

export interface PublishedFile {
  format: 1;
  key: string;
  result: BestResult;
  snapshot: Snapshot;
  /** The build of `result.withUniques`; absent in a file without that version. */
  uniquesSnapshot?: Snapshot;
  /** ISO date of the day the workflow calculated it. */
  publishedAt: string;
}

const hex = (n: number, width: number): string => n.toString(16).padStart(width, "0");

/**
 * A file name made of the key, only `[a-z0-9._-]`, lower case, ending in `.json`. Nothing of the key is lost and two keys
 * never give one name: a colon becomes a dot, a capital letter becomes `-` and its lower-case letter, every other
 * character becomes `_` and its code (two hex digits, or `u` and four for a code unit above 255). The raw characters `-`,
 * `.` and `_` therefore never stand for themselves, so the name can be read back.
 */
export function bestFileName(key: string): string {
  let out = "";
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    const ch = key.charAt(i);
    if ((code >= 0x61 && code <= 0x7a) || (code >= 0x30 && code <= 0x39)) out += ch;
    else if (code >= 0x41 && code <= 0x5a) out += `-${ch.toLowerCase()}`;
    else if (ch === ":") out += ".";
    else out += code < 256 ? `_${hex(code, 2)}` : `_u${hex(code, 4)}`;
  }
  return `${out}.json`;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

const isSnapshot = (v: unknown): v is Snapshot => isObject(v) && isObject(v.tree) && isObject(v.engine);

/**
 * The published file when it is what the request asks for, else null. Never throws. A file is refused when its format is not
 * 1, its key is not `key`, its rule version, class or tier differ from `expect`, it has no winner or no build name, or the
 * snapshot of the build is missing or has no tree and engine part.
 */
export function readPublished(value: unknown, key: string, expect: BestExpect): PublishedFile | null {
  try {
    if (!isObject(value) || value.format !== 1 || value.key !== key) return null;
    if (typeof value.publishedAt !== "string") return null;
    const result = value.result;
    if (!isObject(result)) return null;
    if (result.key !== key) return null;
    if (result.ruleVersion !== expect.ruleVersion) return null;
    if (result.className !== expect.className || result.gearTier !== expect.gearTier) return null;
    const winner = result.winner;
    if (!isObject(winner) || typeof winner.id !== "string" || typeof winner.name !== "string") return null;
    if (typeof winner.ascendancy !== "string") return null;
    if (typeof result.buildName !== "string" || result.buildName === "") return null;
    if (!Array.isArray(result.final) || !Array.isArray(result.pre) || !Array.isArray(result.setAside))
      return null;
    if (!isSnapshot(value.snapshot)) return null;
    let file = value as unknown as PublishedFile;
    // the stand-in measurements are an extra: a damaged part is left out, the file stays valid
    if (result.standIn !== undefined) {
      const standIn = readStandIn(result.standIn);
      const { standIn: _dropped, ...rest } = file.result;
      file = { ...file, result: (standIn ? { ...rest, standIn } : rest) as BestResult };
    }
    // the second version stands only with its own build; a file without the field (an older one) stays valid as it is
    const second = result.withUniques;
    if (second !== undefined) {
      const sound =
        isObject(second) &&
        (typeof second.none === "string" ||
          (typeof second.buildName === "string" &&
            Array.isArray(second.items) &&
            second.items.length > 0 &&
            isSnapshot(value.uniquesSnapshot)));
      if (!sound) {
        const { withUniques: _dropped, ...rest } = file.result;
        const { uniquesSnapshot: _snapshot, ...others } = file;
        return { ...others, result: rest as BestResult };
      }
    }
    return file;
  } catch {
    return null;
  }
}

/**
 * A store that, when the local one has no finished result, asks for the published file of the key once per app start. A file
 * that reads well is kept in the local store (result with `entryId: null` and `source: "published"`, and the winner's
 * snapshot) and answered. Every failure answers null.
 */
export function withPublished(
  store: BestStore,
  fetchFile: (name: string) => Promise<unknown | null>,
): BestStore {
  const asked = new Map<string, Promise<BestResult | null>>();
  return {
    ...store,
    async result(key, expect) {
      const local = await store.result(key);
      if (local) return local;
      if (!expect) return null;
      const earlier = asked.get(key);
      if (earlier) return earlier;
      const ask = (async (): Promise<BestResult | null> => {
        try {
          const file = readPublished(await fetchFile(bestFileName(key)), key, expect);
          if (!file) return null;
          const result: BestResult = { ...file.result, entryId: null, source: "published" };
          const winner = result.winner;
          if (!winner) return null;
          await store.keepSnapshot(key, finalKey(winner.id, winner.ascendancy), file.snapshot);
          if (isUniquesVersion(result.withUniques) && file.uniquesSnapshot)
            await store.keepSnapshot(
              key,
              uniquesRowKey(finalKey(winner.id, winner.ascendancy)),
              file.uniquesSnapshot,
            );
          await store.keepResult(key, result);
          return result;
        } catch {
          return null;
        }
      })();
      asked.set(key, ask);
      // the answer of a failed ask is not kept as a result, but the ask is not repeated in this start
      return ask;
    },
  };
}

/** The real fetch: `no-cache`, eight seconds at most, null on any error or an answer other than 200. */
export async function fetchPublished(name: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUBLISHED_TIMEOUT_MS);
  try {
    const response = await fetch(`${PUBLISHED_BASE}/${name}`, {
      cache: "no-cache",
      signal: controller.signal,
    });
    if (response.status !== 200) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
