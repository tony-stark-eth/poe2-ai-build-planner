import type { KeyValueStore } from "../data/kv";
import type { SpanSupport } from "../guide/stand-in";
import type { RankRow } from "./rank-session";

/**
 * Everything the answer of one stand-in measurement depends on (one build from nothing, `supports: false`, per skill): the
 * pinned PoB2 commit, the engine's own code, the rules text (it holds the constants of the assumed gear), the class, the
 * gear tier. The level and the skill are the entry's own address.
 */
export interface StandInKey {
  commit: string;
  engineId: string;
  rulesId: string;
  className: string;
  tier: string;
}

/** The measure of the ids that were not kept; the rows come back in any order, `done` counts within `ids`. */
export type StandInAsk = (
  ids: readonly string[],
  options: { signal?: AbortSignal; onMeasure?: (done: number) => void },
) => Promise<RankRow[]>;

const ROOT = "standin:v1:";
/** What a key's four first parts have in common: everything but the class and the tier. */
const prefixOf = (k: StandInKey): string => `${ROOT}${k.commit}:${k.engineId}:${k.rulesId}:`;
/** One record per class, tier and level: a map from skill id to row. Small enough to read and write whole. */
const recordOf = (k: StandInKey, level: number): string =>
  `${prefixOf(k)}${encodeURIComponent(k.className)}:${encodeURIComponent(k.tier)}:${level}`;

/** The record of the Support Gems chosen per skill at one level: `supports` is in the name so that no class can clash with it. */
const supportsRecordOf = (k: StandInKey, level: number): string =>
  `${prefixOf(k)}supports:${encodeURIComponent(k.className)}:${encodeURIComponent(k.tier)}:${level}`;

/** Whether a value read from the store is a list of Support Gems (name and tier). */
const isSupportList = (v: unknown): v is SpanSupport[] =>
  Array.isArray(v) &&
  v.every(
    (g) =>
      g !== null &&
      typeof g === "object" &&
      typeof (g as SpanSupport).name === "string" &&
      typeof (g as SpanSupport).tier === "number" &&
      Number.isFinite((g as SpanSupport).tier),
  );

/** The Support Gems of one skill, asked from the engine when they are not kept; null: the engine could not make the build. */
export type SupportsAsk = () => Promise<SpanSupport[] | null>;

const isStrings = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
const isNumberOrNull = (v: unknown): boolean => v === null || (typeof v === "number" && Number.isFinite(v));
const isStringOrNull = (v: unknown): boolean => v === null || typeof v === "string";

/** Whether a value read from the store has the shape of a measured row of that skill (a foreign or damaged entry has not). */
export function isKeptRow(v: unknown, id: string): v is RankRow {
  if (v === null || typeof v !== "object") return false;
  const r = v as Record<string, unknown>;
  return (
    r.id === id &&
    typeof r.name === "string" &&
    isStringOrNull(r.gemType) &&
    isStringOrNull(r.role) &&
    typeof r.figure === "number" &&
    Number.isFinite(r.figure) &&
    isStringOrNull(r.damageKind) &&
    isNumberOrNull(r.minionLimit) &&
    isNumberOrNull(r.castTime) &&
    isStrings(r.reach) &&
    isStrings(r.needs) &&
    isStringOrNull(r.description) &&
    isNumberOrNull(r.allMinions) &&
    isNumberOrNull(r.ehp) &&
    isStringOrNull(r.weapon) &&
    r.error === undefined
  );
}

/**
 * The stand-in measurements of a best build's winner, as the published result carries them: per character level, the row of
 * every skill the choice of the stand-in measured at that level (the pool of the winner as the main skill, and the skill held).
 * Sorted by level and id, so the same measurements are the same bytes.
 */
export interface StandInRows {
  rows: Record<string, Record<string, RankRow>>;
  /** Per level (the last level of a span) and skill id: the Support Gems the engine chooses for it. Absent: none were measured. */
  supports?: Record<string, Record<string, SpanSupport[]>>;
}

/** The measurements of a value read from a file or a store: only the rows that are well formed; null when nothing is left to keep. */
export function readStandIn(value: unknown): StandInRows | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const rows = (value as { rows?: unknown }).rows;
  if (rows === null || typeof rows !== "object" || Array.isArray(rows)) return null;
  const out: StandInRows = { rows: {} };
  for (const [level, byId] of Object.entries(rows)) {
    if (!/^\d+$/.test(level) || byId === null || typeof byId !== "object" || Array.isArray(byId)) continue;
    const kept: Record<string, RankRow> = {};
    for (const [id, row] of Object.entries(byId)) if (isKeptRow(row, id)) kept[id] = row;
    if (Object.keys(kept).length > 0) out.rows[level] = kept;
  }
  const supports = (value as { supports?: unknown }).supports;
  if (supports !== null && typeof supports === "object" && !Array.isArray(supports)) {
    const kept: Record<string, Record<string, SpanSupport[]>> = {};
    for (const [level, byId] of Object.entries(supports)) {
      if (!/^\d+$/.test(level) || byId === null || typeof byId !== "object" || Array.isArray(byId)) continue;
      const lists: Record<string, SpanSupport[]> = {};
      for (const [id, list] of Object.entries(byId)) if (isSupportList(list)) lists[id] = list;
      if (Object.keys(lists).length > 0) kept[level] = lists;
    }
    if (Object.keys(kept).length > 0) out.supports = kept;
  }
  return Object.keys(out.rows).length > 0 ? out : null;
}

/**
 * The kept stand-in measurements: in memory for the session and, with a store, across restarts. Only a row the engine
 * measured is kept (a refusal and anything from a stopped or failed run is asked again next time); the kept row is the row
 * a new measurement gives, because the pool's answer to a request depends on the request alone.
 */
export class StandInCache {
  private readonly memory = new Map<string, Map<string, RankRow>>();
  private pruned: string | null = null;

  /** `store` is asked when first needed (null: memory only). */
  constructor(private readonly store: () => KeyValueStore | null = () => null) {}

  private get disk(): KeyValueStore | null {
    return this.store();
  }

  private async record(key: StandInKey, level: number): Promise<Map<string, RankRow>> {
    const name = recordOf(key, level);
    const held = this.memory.get(name);
    if (held) return held;
    const rows = new Map<string, RankRow>();
    const stored = await this.disk?.get<unknown>(name).catch(() => undefined);
    if (stored !== null && typeof stored === "object" && !Array.isArray(stored))
      for (const [id, row] of Object.entries(stored)) if (isKeptRow(row, id)) rows.set(id, row);
    this.memory.set(name, rows);
    return rows;
  }

  private readonly supportMemory = new Map<string, Map<string, SpanSupport[]>>();

  private async supportRecord(key: StandInKey, level: number): Promise<Map<string, SpanSupport[]>> {
    const name = supportsRecordOf(key, level);
    const held = this.supportMemory.get(name);
    if (held) return held;
    const kept = new Map<string, SpanSupport[]>();
    const stored = await this.disk?.get<unknown>(name).catch(() => undefined);
    if (stored !== null && typeof stored === "object" && !Array.isArray(stored))
      for (const [id, list] of Object.entries(stored)) if (isSupportList(list)) kept.set(id, list);
    this.supportMemory.set(name, kept);
    return kept;
  }

  /**
   * The Support Gems the engine chooses for one skill at a level (the guide's spans before the main skill): the kept answer, else
   * `ask`. Only an answer of the engine is kept (a refusal, `null`, and anything of a stopped run is asked again).
   */
  async supports(
    key: StandInKey,
    level: number,
    skillId: string,
    options: { signal?: AbortSignal },
    ask: SupportsAsk,
  ): Promise<SpanSupport[] | null> {
    const kept = await this.supportRecord(key, level);
    const have = kept.get(skillId);
    if (have) return have;
    const answer = await ask();
    if (answer !== null && !options.signal?.aborted) {
      const list = answer.map((g) => ({ name: g.name, tier: g.tier }));
      kept.set(skillId, list);
      await this.prune(key);
      await this.disk?.put(supportsRecordOf(key, level), Object.fromEntries(kept)).catch(() => {});
      return list;
    }
    return answer;
  }

  /**
   * Keeps measurements that came from elsewhere (the published result of a best build) as if this device had made them; what
   * is already kept stays. Answers how many rows were new.
   */
  async seed(key: StandInKey, data: StandInRows): Promise<number> {
    let added = 0;
    for (const [level, byId] of Object.entries(data.rows)) {
      const kept = await this.record(key, Number(level));
      let changed = false;
      for (const [id, row] of Object.entries(byId))
        if (!kept.has(id) && isKeptRow(row, id)) {
          kept.set(id, row);
          changed = true;
          added++;
        }
      if (changed) {
        await this.prune(key);
        await this.disk?.put(recordOf(key, Number(level)), Object.fromEntries(kept)).catch(() => {});
      }
    }
    for (const [level, byId] of Object.entries(data.supports ?? {})) {
      const kept = await this.supportRecord(key, Number(level));
      let changed = false;
      for (const [id, list] of Object.entries(byId))
        if (!kept.has(id) && isSupportList(list)) {
          kept.set(
            id,
            list.map((g) => ({ name: g.name, tier: g.tier })),
          );
          changed = true;
          added++;
        }
      if (changed) {
        await this.prune(key);
        await this.disk?.put(supportsRecordOf(key, Number(level)), Object.fromEntries(kept)).catch(() => {});
      }
    }
    return added;
  }

  /** Deletes what another commit, engine id or rules id wrote; once per prefix and session. */
  private async prune(key: StandInKey): Promise<void> {
    const prefix = prefixOf(key);
    const disk = this.disk;
    if (!disk || this.pruned === prefix) return;
    this.pruned = prefix;
    try {
      for (const name of await disk.keys(ROOT)) {
        if (name.startsWith(prefix)) continue;
        await disk.delete(name);
        this.memory.delete(name);
        this.supportMemory.delete(name);
      }
    } catch {
      // advisory: the store is only a cache
    }
  }

  /**
   * The rows of `ids` at `level`, in the order of `ids`: the kept ones at once (`onMeasure` counts them as done first), the
   * others through `ask`. A skill the answer lacks is lacking here too. When the run is aborted nothing of it is kept.
   */
  async measure(
    key: StandInKey,
    level: number,
    ids: readonly string[],
    options: { signal?: AbortSignal; onMeasure?: (done: number) => void },
    ask: StandInAsk,
  ): Promise<RankRow[]> {
    const kept = await this.record(key, level);
    const missing = ids.filter((id) => !kept.has(id));
    const have = ids.length - missing.length;
    const answered = new Map<string, RankRow>();
    if (missing.length > 0) {
      if (have > 0) options.onMeasure?.(have);
      const rows = await ask(missing, {
        ...(options.signal && { signal: options.signal }),
        onMeasure: (done) => options.onMeasure?.(have + done),
      });
      for (const row of rows) answered.set(row.id, row);
      if (!options.signal?.aborted) {
        let added = false;
        for (const id of missing) {
          const row = answered.get(id);
          if (row && isKeptRow(row, id)) {
            kept.set(id, row);
            added = true;
          }
        }
        if (added) {
          await this.prune(key);
          await this.disk?.put(recordOf(key, level), Object.fromEntries(kept)).catch(() => {});
        }
      }
    } else if (have > 0) options.onMeasure?.(have);
    return ids.flatMap((id) => {
      const row = kept.get(id) ?? answered.get(id);
      return row ? [row] : [];
    });
  }
}
