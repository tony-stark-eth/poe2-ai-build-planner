import type { GuideBuild } from "../guide/guide";
import type { GuideDeps } from "../guide/make";
import type { SpanSupport } from "../guide/stand-in";
import { type EvaluationPool, PoolEvaluator } from "../optimizer/pool-evaluator";
import { skillFactsPack } from "../rules/skill-facts";
import { type BuildState, defaultAttribute } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { skillGroupName } from "../ui/skill-name";
import { pobPin } from "../ui/state";
import { APP_VERSION } from "../version";
import { loadEngineId } from "./engine-id";
import { damageKeyOf } from "./figure";
import type { Outcome, RankMeasure, RankMeasureRequest } from "./pool";
import type { CheckpointInfo, CheckpointRequest } from "./protocol";
import { rowOf } from "./rank-session";
import { rulesIdOf, rulesPack, treeVersionOf } from "./rules-pack";
import { type createSession, type PoolLike, treeSpecOf } from "./session";
import type { StandInAsk, StandInCache } from "./stand-in-cache";

type Session = ReturnType<typeof createSession>;

/** What the guide reads from the screen's state besides the session. */
export interface GuideScreen {
  graph(): TreeGraph | null;
  build(): BuildState | null;
  /** The pool as the search uses it; null when the pool cannot evaluate candidates. */
  searchPool(): EvaluationPool | null;
  weaponSets(): readonly ReadonlySet<number>[];
  /** Graph indices of the nodes held without a connection. */
  detached(): ReadonlySet<number>;
}

type CheckpointPool = PoolLike & {
  checkpoints?(
    list: readonly CheckpointRequest[],
    options?: { signal?: AbortSignal; onProgress?: (done: number, total: number) => void },
  ): Promise<Outcome<CheckpointInfo[]>>;
  rankSkills?(
    request: RankMeasureRequest,
    options?: {
      signal?: AbortSignal;
      onMeasure?: (measure: RankMeasure, done: number, total: number) => void;
    },
  ): Promise<RankMeasure[]>;
};

/** The main skill as the guide names it: the gem's id when the engine knows the name, else the name (the rules take both). */
async function mainSkillOf(session: Session): Promise<GuideBuild["skill"]> {
  const group = session.skillGroups.peek().find((g) => g.index === session.mainSkill.peek());
  if (!group) return null;
  const names = [skillGroupName(group), ...group.skills];
  const listed = await session.skills();
  if ("skills" in listed)
    for (const name of names) {
      const found = listed.skills.find((s) => s.name === name);
      if (found) return { id: found.id, name: found.name };
    }
  return { id: names[0] as string, name: names[0] as string };
}

/**
 * The inputs of `makeGuide` for the build on screen, built the way the measurement builds them (`make-guide-measure.test.ts`):
 * the evaluator over the pool's helpers, `verify` through `verifyTree` with the held nodes the candidate removes taken out,
 * the nodes the state lacks as `notOrdered` and `held`, the goal, the pin. A sentence when there is nothing to make it for.
 */
export async function buildGuideDeps(
  session: Session,
  screen: GuideScreen,
  standInCache?: StandInCache,
): Promise<{ deps: GuideDeps } | { error: string }> {
  const graph = screen.graph();
  const full = screen.build();
  const stats = session.stats.peek();
  const evaluationPool = screen.searchPool();
  const pool = session.evaluationPool() as CheckpointPool | null;
  if (!graph || !full || !stats || !evaluationPool || !pool)
    return { error: "There is no build with numbers yet." };
  const assumed = session.assumedGear.peek();
  if (assumed && !pool.checkpoints) return { error: "This engine cannot calculate the checkpoints." };
  if (!pool.verifyTree) return { error: "This engine cannot check a whole tree." };
  const skill = await mainSkillOf(session);
  // a main skill that needs another skill: every step that is calculated with it asks the engine for that skill
  const needs = assumed ? await session.needsForMain() : null;
  const sets = session.weaponSetNodes.peek();
  const weaponIds = Object.values(sets).flat();
  // as in the measurements: the weapon-set nodes are not part of the state; the engine holds them and the order passes them through
  const inSets = new Set(screen.weaponSets().flatMap((s) => [...s]));
  const allocated = new Set([...full.allocated].filter((i) => !inSets.has(i)));
  const state: BuildState = {
    ...full,
    allocated,
    attributes: new Map([...full.attributes].filter(([i]) => allocated.has(i))),
  };
  const extras = [...new Set([...session.extraNodes.peek(), ...weaponIds])];
  const held = [...screen.weaponSets().map((s) => [...s]), [...screen.detached()]].filter(
    (g) => g.length > 0,
  );
  const build: GuideBuild = {
    className: graph.classes[state.classIndex]?.name ?? "",
    ascendancyName: graph.ascendancies[state.ascendancyIndex]?.name ?? "",
    level: state.level,
    skill,
    gearTier: assumed?.tier ?? null,
    exclude: (assumed?.excluded ?? []).map((x) => x.id),
    // the unique items the build wears, so that the guide's last step equals the build on screen
    ...(assumed?.uniques && assumed.uniques.length > 0 && { uniques: assumed.uniques }),
    goal: "Damage",
    ...(needs !== null && { needs }),
    // the finished build's choices of the quest rewards, taken by every step but the last
    ...(assumed?.questChoices !== undefined && { questChoices: assumed.questChoices }),
    // a build with helper skills is calculated with them at every checkpoint, minus the ones the player left out
    ...(assumed?.companions !== undefined && {
      companions: {
        exclude: (assumed.companionsExcluded ?? []).map((x) => x.id).sort(),
        use: assumed.companions.map((x) => x.id),
      },
    }),
  };
  const verifyTree = pool.verifyTree.bind(pool);
  const engineId = await loadEngineId();
  return {
    deps: {
      graph,
      state,
      build,
      goal: { kind: "damage", damageKey: damageKeyOf(stats) },
      pin: pobPin,
      appVersion: APP_VERSION,
      engineId,
      notOrdered: extras,
      held,
      evaluator: new PoolEvaluator(evaluationPool, graph, defaultAttribute(graph, state.classIndex)),
      verify: async (tree, candidate) => {
        const gone = new Set(candidate.remove.map((i) => graph.nodes[i]?.id));
        const kept = extras.filter((id) => !gone.has(id));
        const spec = { ...treeSpecOf(graph, tree, kept), level: tree.level };
        const present = new Set(spec.nodes);
        const weaponSetNodes = Object.fromEntries(
          Object.entries(sets).map(([key, ids]) => [key, ids.filter((id) => present.has(id))]),
        );
        const outcome = await verifyTree({
          ...spec,
          ...(Object.keys(weaponSetNodes).length > 0 && { weaponSetNodes }),
        });
        return outcome.status === "ok" ? outcome.value : null;
      },
      rules: async () => {
        const answer = await session.rulesText();
        if ("error" in answer) throw new Error(answer.error);
        return answer.text;
      },
      skillRules: async (id) => {
        const answer = await session.skillRulesText(id);
        if ("error" in answer) throw new Error(answer.error);
        return answer.text;
      },
      // the stand-in skill of the steps before the main skill can be used: builds from nothing on the helpers, as the ranking makes them
      ...(pool.rankSkills && assumed
        ? {
            standIn: {
              skills: async () => {
                const listed = await session.skills();
                if ("error" in listed) throw new Error(listed.error);
                return listed.skills;
              },
              measure: async (level, skillIds, options) => {
                const listed = await session.skills();
                if ("error" in listed) throw new Error(listed.error);
                const byId = new Map(listed.skills.map((s) => [s.id, s]));
                const rank = (pool.rankSkills as NonNullable<CheckpointPool["rankSkills"]>).bind(pool);
                const ask: StandInAsk = async (ids, askOptions) => {
                  const measures = await rank(
                    {
                      className: build.className,
                      level,
                      tier: assumed.tier,
                      skills: [...ids],
                      supports: false,
                    },
                    {
                      ...(askOptions.signal && { signal: askOptions.signal }),
                      ...(askOptions.onMeasure && {
                        onMeasure: (_m: RankMeasure, done: number) => askOptions.onMeasure?.(done),
                      }),
                    },
                  );
                  return measures.flatMap((m) => {
                    const skill = byId.get(m.id);
                    return skill ? [rowOf(skill, m)] : [];
                  });
                };
                if (!standInCache) return ask(skillIds, options);
                const text = await session.rulesText();
                if ("error" in text) throw new Error(text.error);
                const key = {
                  commit: pobPin.commit,
                  engineId,
                  rulesId: await rulesIdOf(text.text),
                  className: build.className,
                  tier: assumed.tier,
                };
                return standInCache.measure(key, level, skillIds, options, ask);
              },
              supports: async (level, skillId, options) => {
                const rank = (pool.rankSkills as NonNullable<CheckpointPool["rankSkills"]>).bind(pool);
                const ask = async (): Promise<SpanSupport[] | null> => {
                  const [measure] = await rank(
                    {
                      className: build.className,
                      level,
                      tier: assumed.tier,
                      skills: [skillId],
                      supports: true,
                    },
                    options.signal ? { signal: options.signal } : {},
                  );
                  if (!measure?.ok || measure.build.skillDisabled !== null) return null;
                  return measure.build.supports.map((g) => ({ name: g.name, tier: g.tier }));
                };
                if (!standInCache) return ask();
                const text = await session.rulesText();
                if ("error" in text) throw new Error(text.error);
                const key = {
                  commit: pobPin.commit,
                  engineId,
                  rulesId: await rulesIdOf(text.text),
                  className: build.className,
                  tier: assumed.tier,
                };
                return standInCache.supports(key, level, skillId, options, ask);
              },
              facts: async () => {
                const answer = await session.rulesText();
                if ("error" in answer) return null;
                const pack = await rulesPack(answer.text, pobPin);
                return (await skillFactsPack(treeVersionOf(pack.rules)))?.file ?? null;
              },
            },
          }
        : {}),
      checkpoints: (list, options) =>
        pool.checkpoints
          ? pool.checkpoints(list, options)
          : Promise.reject(new Error("This engine cannot calculate the checkpoints.")),
    },
  };
}
