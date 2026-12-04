import { appLibrary } from "../library/app-library";
import { MAX_NAME } from "../library/library";
import { libraryIndex, publishIndex } from "../library/library-state";
import { PoolEvaluator } from "../optimizer/pool-evaluator";
import { createTools } from "../tools";
import type { AssistantDeps, AssistantEntry } from "../tools/types";
import { defaultAttribute } from "../tree/build";
import { record } from "../tree/history";
import { searchNodes } from "../tree/search";
import { showAssistantNotice } from "../ui/assistant-notice";
import { openBuild, renameBuild } from "../ui/builds";
import { compareInputOf } from "../ui/guide-compare-view";
import { newBuildClasses } from "../ui/newbuild-skills";
import { playerLevelOfOpen, storePlayerLevel } from "../ui/player-level";
import { skillGroupName } from "../ui/skill-name";
import {
  build,
  changeLevel,
  dataNoteText,
  detachedIndices,
  engineOn,
  flushSave,
  graph,
  history,
  nodeInfo,
  orderHits,
  pobPin,
  points,
  reach,
  searchIndex,
  source,
} from "../ui/state";
import { APP_VERSION } from "../version";
import {
  guideSession,
  heldEntryId,
  openBuildIsUntouched,
  optimise,
  optimiseAvailable,
  rankSession,
  searchPool,
  session,
  uniqueSession,
  whenRepicked,
  yieldUniques,
} from "./app-session";
import { bestSession } from "./best-wiring";
import { engineIdNow } from "./engine-id";
import { POB_MANIFEST } from "./manifest";
import { OPTIMISE_RUNNING } from "./pool";
import { rulesPack, skillRulesPack } from "./rules-pack";

/**
 * The tool interface for a language model (see `src/tools`): the same session, optimiser, tree and search the interface
 * uses, so a tool's numbers are the ones the screen shows.
 */
const ENGINE_OFF_FOR_RULES =
  "The calculation engine is off for this game version, so there are no rules from it.";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** How long a tool waits for a build in the making: below the wait of a tool, which clients cut after about a minute. */
const BUILD_SETTLED_MS = 40_000;

/** Polls until `done` holds; false when `ms` ran out. */
async function until(done: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) return false;
    await wait(20);
  }
  return true;
}

const versionNow = () => source.peek().version;

/** The writing tools' access to the library and the session: the same functions the interface calls. */
const assistant: AssistantDeps = {
  entries() {
    const index = libraryIndex.peek();
    const g = graph.peek();
    return (index?.entries ?? [])
      .filter((e) => !e.deleted)
      .map(
        (e): AssistantEntry => ({
          id: e.id,
          name: e.name,
          className: e.className,
          ascendancy: g?.ascendancies.find((a) => a.id === e.ascendancy)?.name ?? e.ascendancy,
          level: e.level,
          skill: e.skillName,
          gameVersion: e.gameVersion,
          open: index?.active[e.gameVersion] === e.id,
          changedByAssistant: e.assistant !== undefined && (e.revs ?? []).includes(e.assistant),
        }),
      );
  },
  openId: () => libraryIndex.peek()?.active[versionNow()] ?? null,
  ready: () =>
    engineOn.peek() &&
    session.hasBuild.peek() &&
    heldEntryId.peek() !== null &&
    heldEntryId.peek() === (libraryIndex.peek()?.active[versionNow()] ?? null),
  busy: () =>
    optimise.phase.peek() === "running"
      ? "A search of the player is running."
      : guideSession.guide.peek().kind === "running"
        ? "The leveling guide of the player is being made."
        : rankSession.running.peek()
          ? "A skill ranking is running."
          : bestSession.running.peek()
            ? "The best-build rule is running."
            : yieldUniques(),
  async choices() {
    const g = graph.peek();
    if (!g) return { error: "The passive tree is not loaded yet." };
    return {
      classes: newBuildClasses(g).map((c) => c.name),
      ascendancies: g.ascendancies
        .filter((a) => a.released)
        .map((a) => ({ className: g.classes[a.classIndex]?.name ?? "", name: a.name ?? "" })),
    };
  },
  async skills() {
    if (!engineOn.peek())
      return { error: ENGINE_OFF_FOR_RULES.replace("no rules from it", "no builds can be made") };
    const r = await session.skills();
    return "error" in r ? r : r.skills.map((s) => ({ id: s.id, name: s.name }));
  },
  async saveVersion(id) {
    await flushSave();
    const library = await appLibrary();
    const n = await library.saveVersion(id);
    publishIndex(library);
    return n;
  },
  async open(id) {
    await openBuild(id);
    const library = await appLibrary();
    if (library.activeId(versionNow()) !== id) return { error: "The build could not be opened. Try again." };
    if (!engineOn.peek() || (await library.readEngine(id)) === undefined) return { numbers: false };
    const ok = await until(
      () => (session.hasBuild.peek() && heldEntryId.peek() === id) || session.engine.peek().kind === "error",
      120_000,
    );
    const engine = session.engine.peek();
    if (!ok || engine.kind === "error")
      return {
        error: engine.kind === "error" ? engine.message : "The engine took too long to load the build.",
      };
    return { numbers: true };
  },
  async make(request) {
    const g = graph.peek();
    if (!g) return { error: "The passive tree is not loaded yet." };
    const library = await appLibrary();
    const previousId = library.activeId(versionNow());
    await flushSave();
    // an untouched open build is taken over by the new one: save what it was first, so that Undo can bring it back
    const rev =
      previousId !== null && (await openBuildIsUntouched()) ? await library.saveVersion(previousId) : null;
    const made = await session.createBuild({
      className: request.className,
      ...(request.ascendancy ? { ascendancyName: request.ascendancy } : {}),
      level: request.level,
      skill: request.skillId,
      gear: request.gearTier,
      ...(request.helperSkills && { companions: true }),
    });
    if (made.error) return { error: made.error };
    await made.done;
    const id = library.activeId(versionNow());
    const engine = session.engine.peek();
    if (id === null || heldEntryId.peek() !== id || engine.kind === "error")
      return { error: engine.kind === "error" ? engine.message : "The build could not be made. Try again." };
    publishIndex(library);
    const name = library.index().entries.find((e) => e.id === id)?.name ?? "";
    return { id, name, previousId, rev: id === previousId ? rev : null };
  },
  async copy(id, name) {
    const library = await appLibrary();
    const entry = library.index().entries.find((e) => e.id === id);
    if (!entry || entry.deleted) return { error: "That build does not exist any more." };
    await flushSave();
    const suffix = " (copy)";
    const copyName = name ?? `${entry.name.slice(0, MAX_NAME - suffix.length)}${suffix}`;
    const copyId = await library.copy(id, copyName);
    if (copyId === null) return { error: "The build could not be copied." };
    publishIndex(library);
    return { id: copyId, name: copyName };
  },
  rename: (id, name) => renameBuild(id, name),
  applyTree(state) {
    const h = history.peek();
    if (h) history.value = record(h, state);
  },
  verify: (state) => session.verify(state),
  async settle() {
    await session.sync();
    await whenRepicked();
    await session.sync();
    await until(() => session.engine.peek().kind !== "calculating", 120_000);
  },
  async setLevel(level) {
    if (session.assumedGear.peek()) return session.remake({ level });
    changeLevel(level);
    return { error: null };
  },
  setSkill: (skillId) => session.remake({ skillId }),
  setGearTier: (tier) => session.setGearTier(tier),
  setSupports: (exclude) => session.setSupports(exclude),
  setCompanions: (exclude) => session.setCompanions(exclude),
  setUnique: (slot, name) => session.setUnique(slot, name),
  async announce(change) {
    const library = await appLibrary();
    if (change.kind === "changed") await library.markAssistant(change.id, change.rev);
    publishIndex(library);
    showAssistantNotice(change);
  },
};

const buildSettled = (): Promise<boolean> =>
  until(
    () => !session.making.peek() && !session.fitting.peek() && session.engine.peek().kind !== "calculating",
    BUILD_SETTLED_MS,
  );

export const tools = createTools({
  graph: () => graph.peek(),
  build: () => build.peek(),
  points: () => points.peek(),
  stats: () => session.stats.peek(),
  skillUse: () => session.skillUse.peek(),
  engineOn: () => engineOn.peek(),
  engineKind: () => session.engine.peek().kind,
  mainSkill: () => {
    const main = session.skillGroups.peek().find((g) => g.index === session.mainSkill.peek());
    return main ? skillGroupName(main) : null;
  },
  made: () => {
    const a = session.assumedGear.peek();
    if (!a) return null;
    const main = session.skillGroups.peek().find((g) => g.index === session.mainSkill.peek());
    return {
      gearTier: a.tier,
      gemLevel: main?.gemLevel ?? null,
      supports: main?.supports?.map((s) => ({ name: s.name, tier: s.tier })) ?? null,
      companions: a.companions ?? null,
      trigger: a.trigger ?? null,
      companionsRejected: a.companionsRejected ?? [],
      companionsExcluded: a.companionsExcluded ?? [],
      questChoices: a.questChoices ?? null,
      supportChoices: [
        ...a.supports.filter((x) => x.id !== "").map((x) => ({ id: x.id, name: x.name, leftOut: false })),
        ...a.excluded.map((x) => ({ id: x.id, name: x.name, leftOut: true })),
      ],
      helperChoices:
        a.companions === undefined
          ? null
          : [
              ...a.companions.map((x) => ({ id: x.id, name: x.name, leftOut: false })),
              ...(a.companionsExcluded ?? []).map((x) => ({ id: x.id, name: x.name, leftOut: true })),
            ],
    };
  },
  playerLevel: {
    get: () => playerLevelOfOpen.peek(),
    set: (entryId, level) => storePlayerLevel(entryId, level),
  },
  treeVersion: () => source.peek().version,
  pobCommit: POB_MANIFEST.commit,
  appVersion: APP_VERSION,
  engineId: engineIdNow,
  get dataNote() {
    return dataNoteText();
  },
  search: (query) => {
    const g = graph.peek();
    const index = searchIndex.peek();
    if (!g || !index || query.trim() === "") return [];
    return orderHits(g, build.peek()?.ascendancyIndex ?? -1, searchNodes(index, query).hits);
  },
  describe: (i) => {
    const g = graph.peek();
    const b = build.peek();
    return g && b ? nodeInfo(g, b, reach.peek(), i, undefined, detachedIndices.peek()) : null;
  },
  evaluator: () => {
    const pool = searchPool();
    const g = graph.peek();
    const b = build.peek();
    if (!pool || !g || !b) return null;
    const evaluate = new PoolEvaluator(pool, g, defaultAttribute(g, b.classIndex));
    return async (candidate) => (await evaluate.evaluate([candidate]))[0] ?? null;
  },
  optimiseAvailable: () => optimiseAvailable.peek(),
  buildSettled,
  checkItem: async (text, slot) => {
    if (optimise.busy.peek()) throw new Error(OPTIMISE_RUNNING);
    const outcome = await session.checkItem(text, slot);
    return outcome.status === "ok" ? outcome.value : null;
  },
  compareGuide: async (code) => {
    const answer = await session.compareGuide(code);
    // the build on screen may have been changed while the guide was calculated
    if (!(await buildSettled()))
      throw new Error("The build changed while the guide was calculated. Ask again in a moment.");
    const stats = session.stats.peek();
    const state = build.peek();
    const g = graph.peek();
    if (stats === null || state === null || g === null) return null;
    return compareInputOf(
      answer,
      stats,
      state,
      g,
      session.skillGroups.peek(),
      session.mainSkill.peek(),
      session.assumedGear.peek(),
    );
  },
  optimise,
  assistant,
  guide: {
    state: guideSession.guide,
    stale: guideSession.guideStale,
    make: guideSession.makeGuideNow,
    cancel: guideSession.cancelGuide,
    forgetOutcome: guideSession.forgetOutcome,
  },
  rank: {
    state: rankSession.state,
    start: rankSession.start,
    cancel: rankSession.cancel,
    forgetOutcome: rankSession.forgetOutcome,
  },
  uniques: {
    state: uniqueSession.state,
    stale: uniqueSession.stale,
    start: uniqueSession.start,
    cancel: uniqueSession.cancel,
    forgetOutcome: uniqueSession.forgetOutcome,
    wears: () => {
      const a = session.assumedGear.peek();
      return (a?.uniques ?? []).map((u) => {
        const said = a?.wornUniques?.find((w) => w.slot === u.slot && w.name === u.name);
        return {
          slot: u.slot,
          name: u.name,
          base: said?.base ?? null,
          levelRequirement: said?.levelRequirement ?? null,
          worn: said?.worn ?? null,
          notCalculated: said?.notCalculated ?? [],
          grantsSkill: said?.grantsSkill ?? null,
        };
      });
    },
  },
  best: {
    state: bestSession.state,
    start: bestSession.start,
    busyReason: () => bestSession.busyReason.peek(),
    cancel: bestSession.cancel,
    forgetOutcome: bestSession.forgetOutcome,
  },
  rules: async () => {
    if (!engineOn.peek()) return { error: ENGINE_OFF_FOR_RULES };
    const answer = await session.rulesText();
    return "error" in answer ? answer : { pack: await rulesPack(answer.text, pobPin) };
  },
  skillRules: async (skill) => {
    if (!engineOn.peek()) return { error: ENGINE_OFF_FOR_RULES };
    const answer = await session.skillRulesText(skill);
    if ("error" in answer) return answer;
    const pack = skillRulesPack(answer.text, POB_MANIFEST);
    const name = (pack.skillRules as { name?: unknown } | null)?.name;
    const held = typeof name === "string" ? await session.needsOfSkillName(name) : null;
    return {
      pack: held
        ? {
            ...pack,
            needs: { types: held.request.types, verb: held.request.verb, statement: held.statement },
          }
        : pack,
    };
  },
});
