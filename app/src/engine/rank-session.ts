import { computed, type ReadonlySignal, type Signal, signal } from "@preact/signals";
import type { KeyValueStore } from "../data/kv";
import type { RankMeasure, RankMeasureRequest } from "./pool";
import type { DamageKind, GearTier, NewBuildInfo, SkillInfo } from "./protocol";

/** What `rank_skills` measures: a class, a level and a gear tier, for the usable skills or for a list of them. */
export interface RankRequest {
  className: string;
  level: number;
  gearTier: GearTier;
  /** The rules id of the pinned PoB2 commit (part of the cache key: other rules, other numbers). */
  rulesId: string;
  /** Gem ids to measure; null: every usable skill. */
  skillIds: readonly string[] | null;
  /** Choose Support Gems for each build (the full build); false: none. */
  supports: boolean;
}

/** One skill's measure as the tool tells it. Every number is the engine's; `figure` is its damage figure. */
export interface RankRow {
  id: string;
  name: string;
  gemType: string | null;
  /** What the skill is for (damage, minion, buff, ...), the engine's role of the build's main group. */
  role: string | null;
  /** The engine's damage figure (the larger of TotalDPS and CombinedDPS); 0 when the skill gave none. */
  figure: number;
  damageKind: DamageKind | null;
  minionLimit: number | null;
  /** Seconds for one use as PoB2 calculated it; null when there is none. */
  castTime: number | null;
  /** "area", "chain", "projectile" (sorted); empty when none. */
  reach: string[];
  /** What the skill needs before it deals its figure (own words: "corpse", "consumes freeze", ...); empty when nothing. */
  needs: string[];
  /** PoB2's description text of the skill as loaded, null when it has none. */
  description: string | null;
  /** PoB2's Full DPS with all minions out, for a per-minion skill with a limit. */
  allMinions: number | null;
  ehp: number | null;
  /** The base type of the weapon the gear assumed, null when it has none. */
  weapon: string | null;
  /** Why the build could not be made, when it could not. */
  error?: string;
}

export interface RankResult {
  /** The rows of the requested skills, in the order of the request. */
  rows: RankRow[];
}

export type RankState =
  | { kind: "idle" }
  | { kind: "running"; key: string; className: string; level: number; done: number; total: number }
  | { kind: "ready"; key: string; result: RankResult }
  | { kind: "failed"; key: string; message: string };

export interface RankSessionDeps {
  /** The skills the engine has (starts the engine); a sentence when it cannot say. */
  skills(): Promise<{ skills: SkillInfo[] } | { error: string }>;
  /** The ids of the usable skills; a sentence when the engine cannot say. */
  usable(): Promise<{ ids: Set<string> } | { error: string }>;
  /** The measures of the builds (api.lua `createBuild`) on the helpers; null while the engine is not running. */
  measure(): RankMeasurer | null;
  /** Where finished rows are kept between runs (the store of the `usableSkills` answer). */
  store(): KeyValueStore | null;
  /** The pinned PoB2 commit (part of the cache key). */
  commit: string;
  /** True while Optimise searches. */
  optimiseRunning(): boolean;
  /** True while the leveling guide is made. */
  guideRunning(): boolean;
  /** True while another long run (the best-build rule) holds the engine; the run itself starts with `owner`. */
  otherRunning?(): boolean;
}

export type RankMeasurer = (
  request: RankMeasureRequest,
  options: {
    signal: AbortSignal;
    onMeasure: (measure: RankMeasure, done: number, total: number) => void;
  },
) => Promise<RankMeasure[]>;

export interface RankSession {
  state: Signal<RankState>;
  /** True while a ranking is made. */
  running: ReadonlySignal<boolean>;
  /**
   * Starts the ranking for the request, or answers at once from what is kept. "busy" while Optimise or the guide runs, or
   * while a ranking for another request runs; "started" otherwise (also when the same request already runs). The state is
   * `running` before the first await. Never rejects; the outcome is in `state`.
   */
  start(request: RankRequest, options?: { owner?: boolean }): Promise<"started" | "busy">;
  /** Stops a run; the rows finished so far are kept. The state goes back to idle. */
  cancel(): void;
  /** After a failed answer was given: back to idle. */
  forgetOutcome(): void;
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e)).split("\n")[0] ?? "";

/** The key a ranking is kept under (`v2`: rows since the skill's use is part of them): the commit, the rules, class, level, gear tier and whether Support Gems were chosen. */
export function rankKey(commit: string, r: RankRequest): string {
  return `rank:${commit}:${r.rulesId}:${r.className}:${r.level}:${r.gearTier}:${r.supports ? "supports" : "none"}:v2`;
}

/** The figure of a build's numbers as the engine defines it: the larger of TotalDPS and CombinedDPS. */
const figureOf = (build: NewBuildInfo): number =>
  Math.max(0, build.stats.TotalDPS ?? 0, build.stats.CombinedDPS ?? 0);

export function rowOf(skill: SkillInfo, measure: RankMeasure): RankRow {
  const base = {
    id: skill.id,
    name: skill.name,
    gemType: skill.gemType,
    role: null,
    figure: 0,
    damageKind: null,
    minionLimit: null,
    castTime: null,
    reach: [] as string[],
    needs: [] as string[],
    description: null,
    allMinions: null,
    ehp: null,
    weapon: null,
  };
  if (!measure.ok) return { ...base, error: measure.message };
  const b = measure.build;
  const main = b.skillGroups.find((g) => g.index === b.mainSkillGroup);
  const weapon = b.gear.find((g) => g.slot === "Weapon 1")?.base ?? null;
  const disabled = b.skillDisabled !== null;
  return {
    ...base,
    role: main?.role ?? null,
    figure: disabled ? 0 : figureOf(b),
    damageKind: disabled ? null : (b.stats.DamageKind ?? null),
    minionLimit: b.stats.MinionLimit ?? null,
    castTime: b.skillUse?.castTime ?? null,
    reach: b.skillUse?.reach ?? [],
    needs: b.skillUse?.needs ?? [],
    description: b.skillUse?.description ?? null,
    allMinions: disabled ? null : (b.allMinions ?? null),
    ehp: b.stats.TotalEHP,
    weapon,
    ...(disabled && { error: b.skillDisabled as string }),
  };
}

/**
 * What the app knows about a skill ranking. The finished rows are kept in memory and in the store under `rankKey`, per skill,
 * so a second call for the same class, level and tier answers at once and a list of skills reuses rows a full ranking made.
 */
export function createRankSession(deps: RankSessionDeps): RankSession {
  const state = signal<RankState>({ kind: "idle" });
  const memory = new Map<string, Record<string, RankRow>>();
  let current: { key: string; controller: AbortController } | null = null;
  const running = computed(() => state.value.kind === "running");

  async function kept(key: string): Promise<Record<string, RankRow>> {
    const hit = memory.get(key);
    if (hit) return hit;
    const stored = await deps
      .store()
      ?.get<Record<string, RankRow>>(key)
      .catch(() => undefined);
    const rows = stored && typeof stored === "object" ? stored : {};
    memory.set(key, rows);
    return rows;
  }

  async function keep(key: string, rows: Record<string, RankRow>): Promise<void> {
    memory.set(key, rows);
    await deps
      .store()
      ?.put(key, rows)
      .catch(() => {});
  }

  async function run(request: RankRequest, key: string, controller: AbortController): Promise<void> {
    const live = () => current?.controller === controller;
    const progress = (done: number, total: number) => {
      if (live())
        state.value = {
          kind: "running",
          key,
          className: request.className,
          level: request.level,
          done,
          total,
        };
    };
    try {
      const all = await deps.skills();
      if ("error" in all) throw new Error(all.error);
      const byId = new Map(all.skills.map((s) => [s.id, s]));
      let ids: string[];
      if (request.skillIds) ids = [...request.skillIds];
      else {
        const usable = await deps.usable();
        if ("error" in usable) throw new Error(usable.error);
        ids = all.skills.filter((s) => usable.ids.has(s.id)).map((s) => s.id);
      }
      const rows = { ...(await kept(key)) };
      const missing = ids.filter((id) => !rows[id]);
      const have = ids.length - missing.length;
      progress(have, ids.length);
      if (missing.length > 0) {
        const measurer = deps.measure();
        if (!measurer) throw new Error("The calculation engine is not running.");
        const measureRequest: RankMeasureRequest = {
          className: request.className,
          level: request.level,
          tier: request.gearTier,
          skills: missing,
          supports: request.supports,
        };
        try {
          await measurer(measureRequest, {
            signal: controller.signal,
            onMeasure: (measure, done) => {
              const skill = byId.get(measure.id);
              if (skill) rows[measure.id] = rowOf(skill, measure);
              progress(have + done, ids.length);
            },
          });
        } finally {
          // what is finished is kept, also when the run was stopped or failed
          await keep(key, rows);
        }
      }
      if (!live()) return;
      current = null;
      if (controller.signal.aborted) return;
      state.value = {
        kind: "ready",
        key,
        result: { rows: ids.flatMap((id) => (rows[id] ? [rows[id] as RankRow] : [])) },
      };
    } catch (e) {
      if (!live()) return;
      current = null;
      state.value = { kind: "failed", key, message: message(e) || "The ranking could not be made." };
    }
  }

  return {
    state,
    running,
    async start(request, options) {
      const key = rankKey(deps.commit, request);
      const s = state.peek();
      if (current) return current.key === key ? "started" : "busy";
      if (deps.optimiseRunning() || deps.guideRunning()) return "busy";
      if (options?.owner !== true && deps.otherRunning?.()) return "busy";
      if (s.kind === "ready" && s.key === key && !request.skillIds) return "started";
      const controller = new AbortController();
      current = { key, controller };
      state.value = {
        kind: "running",
        key,
        className: request.className,
        level: request.level,
        done: 0,
        total: 0,
      };
      void run(request, key, controller);
      return "started";
    },
    cancel() {
      if (!current) return;
      const { controller } = current;
      current = null;
      controller.abort();
      state.value = { kind: "idle" };
    },
    forgetOutcome() {
      if (state.peek().kind === "failed") state.value = { kind: "idle" };
    },
  };
}
