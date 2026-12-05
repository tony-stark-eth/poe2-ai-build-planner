// The best-build rule's access to the app: the same session, optimiser, ranking and library the interface and the tools use.
// Kept apart from `best/run.ts` so that the steps stay testable with fakes.
import { effect } from "@preact/signals";
import { fetchPublished, withPublished } from "../best/published";
import { figureOfStats } from "../best/rule";
import {
  type BestDeps,
  type BestOutcome,
  type BestStore,
  type BuildNumbers,
  bestKey,
  kvBestStore,
  type Snapshot,
} from "../best/run";
import { createBestSession } from "../best/session";
import type { UniqueDeps, UniqueRowInfo } from "../best/uniques";
import { appLibrary } from "../library/app-library";
import { publishIndex } from "../library/library-state";
import { attributeGaps, totalGap } from "../optimizer/requirements";
import { skillFactsPack } from "../rules/skill-facts";
import { timings } from "../timings";
import { openBuild, reloadBuild } from "../ui/builds";
import { mainAttributes } from "../ui/newbuild-skills";
import { saveBuild } from "../ui/saved-build";
import { build, flushSave, graph, source } from "../ui/state";
import { APP_VERSION } from "../version";
import {
  guideSession,
  heldEntryId,
  optimise,
  rankSession,
  scratch,
  session,
  standInCache,
  uniqueSession,
  whenRepicked,
  yieldUniques,
} from "./app-session";
import { bestDriving, bestRunning } from "./best-state";
import { damageFigure } from "./figure";
import { createEngineFileStore } from "./files";
import { standInKeyOf } from "./guide-deps";
import { POB_MANIFEST } from "./manifest";
import type { GearTier, Stats } from "./protocol";
import { rulesPack, treeVersionOf } from "./rules-pack";

const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

async function until(done: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) return false;
    await wait(20);
  }
  return true;
}

const numbersOf = (stats: Stats | null): BuildNumbers | null =>
  stats === null
    ? null
    : {
        figure: figureOfStats(stats),
        damageKind: stats.DamageKind ?? null,
        ehp: typeof stats.TotalEHP === "number" ? stats.TotalEHP : null,
        totalDps: damageFigure(stats).value,
      };

/** Waits until the engine has the numbers of the build on screen (the same wait the writing tools use after a change). */
async function settle(): Promise<boolean> {
  await session.sync();
  await whenRepicked();
  await session.sync();
  return until(() => session.engine.peek().kind !== "calculating", 120_000);
}

let previousId: string | null = null;
let rankStore: ReturnType<typeof createEngineFileStore> | null | undefined;
const store = () => {
  try {
    rankStore ??= createEngineFileStore();
  } catch {
    rankStore = null;
  }
  return rankStore;
};

/** A name the list does not hold yet: the name itself, or with " (2)", " (3)". */
async function freeName(name: string, ownId: string | null): Promise<string> {
  const library = await appLibrary();
  const version = source.peek().version;
  const taken = new Set(
    library
      .index()
      .entries.filter((e) => e.gameVersion === version && !e.deleted && e.id !== ownId)
      .map((e) => e.name),
  );
  let out = name;
  for (let n = 2; taken.has(out); n++) {
    const suffix = ` (${n})`;
    out = `${name.slice(0, 60 - suffix.length)}${suffix}`;
  }
  return out;
}

/**
 * After a build was opened from the library: waits until the engine has it and fits it, so that the header shows the figures
 * the rule recorded (a stored build is calculated as it was saved; the fit is the calculation every made build is shown by).
 */
async function loadedAndFitted(id: string): Promise<void> {
  await until(
    () => session.hasBuild.peek() && heldEntryId.peek() === id && session.engine.peek().kind === "ready",
    180_000,
  );
  if (heldEntryId.peek() !== id) return;
  await session.fit();
  await settle();
}

/** Saves a winner from its snapshot as a new build in the list and opens it. */
async function createFrom(winner: { snapshot: Snapshot; name: string; skill: string }): Promise<string> {
  const library = await appLibrary();
  const version = source.peek().version;
  await flushSave();
  const id = await library.create(version, {
    name: await freeName(winner.name, null),
    origin: "new-build",
    tree: winner.snapshot.tree,
    engine: winner.snapshot.engine,
  });
  await library.setSkillName(id, winner.skill);
  publishIndex(library);
  await reloadBuild(id);
  await loadedAndFitted(id);
  return id;
}

/** Puts a build into the working entry (made first when the run has none), shows it and fits it. */
async function openInWorkingEntry(snapshot: Snapshot): Promise<BestOutcome<BuildNumbers>> {
  const library = await appLibrary();
  const version = source.peek().version;
  await flushSave();
  let id = scratch.id;
  if (id === null) {
    id = await library.create(version, {
      name: "Best build (working)",
      origin: "new-build",
      tree: snapshot.tree,
      engine: snapshot.engine,
    });
    scratch.id = id;
  } else {
    if (library.activeId(version) !== id) await library.setOpen(version, id);
    await library.writeTree(version, snapshot.tree as never);
    await library.writeEngine(version, snapshot.engine);
  }
  publishIndex(library);
  await reloadBuild(id);
  await loadedAndFitted(id);
  if (!(await settle())) return { ok: false, error: "The engine did not settle." };
  const numbers = numbersOf(session.stats.peek());
  return numbers ? { ok: true, value: numbers } : { ok: false, error: "The build has no numbers." };
}

/** The job "Unique items" on the working build, and the wait for its end. */
async function measureUniques(
  onProgress: (done: number, total: number) => void,
): Promise<BestOutcome<UniqueRowInfo[]>> {
  bestDriving.value = true;
  try {
    const started = await uniqueSession.start();
    if (started === "busy") return { ok: false, error: "Another long run holds the engine." };
    if (typeof started === "object") return { ok: false, error: started.refused };
    await new Promise<void>((resolve) => {
      let finished = false;
      let stop: (() => void) | null = null;
      stop = uniqueSession.state.subscribe((s) => {
        if (s.kind === "running") onProgress(s.done, s.total);
        else {
          finished = true;
          stop?.();
          resolve();
        }
      });
      if (finished) stop();
    });
  } finally {
    bestDriving.value = false;
  }
  const s = uniqueSession.state.peek();
  if (s.kind === "ready") return { ok: true, value: s.findings.rows };
  if (s.kind === "failed") {
    uniqueSession.forgetOutcome();
    return { ok: false, error: s.message };
  }
  return { ok: false, error: "The measurement was stopped." };
}

const uniqueDeps: UniqueDeps = {
  open: openInWorkingEntry,
  measure: measureUniques,
  async wear(slot, name) {
    const done = await session.setUnique(slot as never, name);
    if (done.error !== null) return { ok: false, error: done.error };
    if (!(await settle())) return { ok: false, error: "The engine did not settle after the change." };
    const numbers = numbersOf(session.stats.peek());
    return numbers ? { ok: true, value: numbers } : { ok: false, error: "The build has no numbers." };
  },
  async close() {
    const had = scratch.id !== null;
    await deps.end(null);
    // the winner's entry is opened again; the fit is the calculation every made build is shown by
    if (had && previousId !== null) await loadedAndFitted(previousId);
  },
  state() {
    const stats = session.stats.peek();
    return {
      worn: (session.assumedGear.peek()?.uniques ?? []).map((u) => ({ slot: u.slot, name: u.name })),
      // numbers that cannot be read count as a gap: a version that cannot be checked is not valid
      missing: stats === null ? 1 : totalGap(attributeGaps(stats)),
    };
  },
};

const deps: BestDeps = {
  uniques: uniqueDeps,
  mains(className) {
    const g = graph.peek();
    return mainAttributes(g?.classes.find((c) => c.name === className));
  },
  ascendancies(className) {
    const g = graph.peek();
    return (g?.ascendancies ?? [])
      .filter((a) => a.released && g?.classes[a.classIndex]?.name === className)
      .map((a) => a.name ?? "");
  },
  async skills() {
    const r = await session.skills();
    return "error" in r ? { ok: false, error: r.error } : { ok: true, value: r.skills };
  },
  async rank(request, onProgress) {
    bestDriving.value = true;
    try {
      const started = await rankSession.start(request, { owner: true });
      if (started === "busy") return { ok: false, error: "Another long run holds the engine." };
      await new Promise<void>((resolve) => {
        let finished = false;
        let stop: (() => void) | null = null;
        stop = rankSession.state.subscribe((s) => {
          if (s.kind === "running") onProgress(s.done, s.total);
          else {
            finished = true;
            stop?.();
            resolve();
          }
        });
        if (finished) stop();
      });
    } finally {
      bestDriving.value = false;
    }
    const s = rankSession.state.peek();
    if (s.kind === "ready") return { ok: true, value: s.result.rows };
    if (s.kind === "failed") {
      rankSession.forgetOutcome();
      return { ok: false, error: s.message };
    }
    return { ok: false, error: "The ranking was stopped." };
  },
  async standInSupports(request) {
    const pool = session.evaluationPool();
    if (!pool?.rankSkills) return null;
    const [measure] = await pool.rankSkills({
      className: request.className,
      level: request.level,
      tier: request.gearTier,
      skills: [request.skillId],
      supports: true,
    });
    if (!measure?.ok || measure.build.skillDisabled !== null) return null;
    return measure.build.supports.map((g) => ({ name: g.name, tier: g.tier }));
  },
  async keepStandIn(result) {
    // the measurements of the guide's stand-in choice go where the guide looks for them (nothing is measured twice)
    if (!result.standIn) return;
    const key = await standInKeyOf(session, result.className, result.gearTier);
    await standInCache.seed(key, result.standIn);
  },
  async facts() {
    const answer = await session.rulesText();
    if ("error" in answer) return null;
    const pack = await skillFactsPack(treeVersionOf(JSON.parse(answer.text)));
    return pack?.file ?? null;
  },
  async identity() {
    const answer = await session.rulesText();
    if ("error" in answer) throw new Error(answer.error);
    const pack = await rulesPack(answer.text, POB_MANIFEST);
    const facts = await skillFactsPack(treeVersionOf(pack.rules));
    return {
      rulesId: pack.rulesId,
      commit: POB_MANIFEST.commit,
      appVersion: APP_VERSION,
      factsId: facts?.factsId ?? null,
      treeVersion: treeVersionOf(pack.rules),
    };
  },
  async make(args) {
    const made = await session.createBuild(
      {
        className: args.className,
        ...(args.ascendancy ? { ascendancyName: args.ascendancy } : {}),
        level: args.level,
        skill: args.skillId,
        gear: args.gearTier,
        companions: true,
      },
      { scratch: true },
    );
    if (made.error) return { ok: false, error: made.error };
    await made.done;
    const engine = session.engine.peek();
    if (engine.kind === "error") return { ok: false, error: engine.message, transient: true };
    if (!session.hasBuild.peek() || heldEntryId.peek() !== scratch.id)
      return { ok: false, error: "The build could not be made." };
    return { ok: true, value: null };
  },
  async optimise(budget, options): Promise<BestOutcome<BuildNumbers>> {
    optimise.goal.value = "damage";
    if (optimise.phase.peek() !== "setup") optimise.open();
    bestDriving.value = true;
    try {
      optimise.start({ budget, rounds: options?.rounds ?? true });
    } finally {
      bestDriving.value = false;
    }
    await new Promise<void>((resolve) => {
      let finished = false;
      let stop: (() => void) | null = null;
      stop = optimise.phase.subscribe((phase) => {
        if (phase !== "running") {
          finished = true;
          stop?.();
          resolve();
        }
      });
      if (finished) stop();
    });
    const phase = optimise.phase.peek();
    if (phase === "notice")
      return { ok: false, error: optimise.notice.peek() || "The search failed.", transient: true };
    const proposal = optimise.proposal.peek();
    if (phase !== "proposal" || !proposal)
      return { ok: false, error: "The search was stopped.", transient: true };
    const numbers = numbersOf(proposal.result.stats);
    // the search has just recorded its timings: the seconds of each round, for the trail of the stage
    const roundSeconds = timings.peek().search?.rounds?.map((r) => Math.round(r.seconds * 10) / 10);
    const roundParts = timings
      .peek()
      .search?.rounds?.map((r) =>
        Object.fromEntries(
          Object.entries(r.parts ?? {}).map(([name, p]) => [
            name,
            { ...p, seconds: Math.round(p.seconds * 10) / 10 },
          ]),
        ),
      );
    return numbers
      ? {
          ok: true,
          value: {
            ...numbers,
            ...(proposal.result.stoppedEarly === true && { stoppedEarly: true }),
            ...(roundSeconds && { roundSeconds }),
            ...(roundParts && { roundParts }),
          },
        }
      : { ok: false, error: "The search gave no numbers." };
  },
  async apply() {
    const proposal = optimise.proposal.peek();
    if (optimise.phase.peek() !== "proposal" || !proposal)
      return { ok: false, error: "There is no proposal to apply." };
    if (!proposal.empty) {
      const before = build.peek();
      optimise.applyProposal();
      if (build.peek() === before)
        return { ok: false, error: "The proposal needs more points than the build has." };
    } else optimise.discard();
    // numbers read before the engine settled would be those of the build before: an error, never a stale figure
    if (!(await settle()))
      return { ok: false, error: "The engine did not settle after the change.", transient: true };
    const numbers = numbersOf(session.stats.peek());
    return numbers ? { ok: true, value: numbers } : { ok: false, error: "The build has no numbers." };
  },
  async snapshot() {
    const g = graph.peek();
    const b = build.peek();
    const id = heldEntryId.peek();
    if (!g || !b || id === null) return null;
    await flushSave();
    const library = await appLibrary();
    const engine = await library.readEngine(id);
    if (engine === undefined) return null;
    const code = (engine as { code?: unknown }).code;
    return { snapshot: { tree: saveBuild(g, b), engine }, code: typeof code === "string" ? code : null };
  },
  abortWork() {
    if (optimise.phase.peek() === "running") optimise.cancel();
    if (rankSession.running.peek()) rankSession.cancel();
    if (uniqueSession.running.peek()) uniqueSession.cancel();
  },
  async begin() {
    const library = await appLibrary();
    previousId = library.activeId(source.peek().version);
    await flushSave();
    scratch.id = null;
  },
  async end(winner) {
    const library = await appLibrary();
    const version = source.peek().version;
    const id = scratch.id;
    scratch.id = null;
    optimise.close();
    if (winner) {
      // every step was kept by an earlier run, so no working build was made in this one: the winner is made from its snapshot
      if (id === null) return createFrom(winner);
      await flushSave();
      if (library.activeId(version) !== id) await library.setOpen(version, id);
      await library.writeTree(version, winner.snapshot.tree as never);
      await library.writeEngine(version, winner.snapshot.engine);
      await library.rename(id, await freeName(winner.name, id));
      await library.setSkillName(id, winner.skill);
      publishIndex(library);
      await reloadBuild(id);
      await loadedAndFitted(id);
      return id;
    }
    if (id === null) return null;
    const entry = previousId === null ? undefined : library.index().entries.find((e) => e.id === previousId);
    if (entry && !entry.deleted) await openBuild(entry.id);
    await library.markDeleted(id);
    publishIndex(library);
    return null;
  },
  async place(entryId, winner) {
    const library = await appLibrary();
    const entry = entryId === null ? undefined : library.index().entries.find((e) => e.id === entryId);
    if (entry && !entry.deleted) {
      const open = library.activeId(source.peek().version) === entry.id;
      await openBuild(entry.id);
      if (!open) await loadedAndFitted(entry.id);
      return entry.id;
    }
    return createFrom(winner);
  },
  now: () => performance.now(),
};

let publishedFor: { kv: NonNullable<ReturnType<typeof store>>; store: BestStore } | null = null;

/** The best-build rule: one run at a time, blocked while Optimise, the guide or a ranking runs. */
export const bestSession = createBestSession({
  deps: () => (session.evaluationPool() ? deps : null),
  store: () => {
    const kv = store();
    if (!kv) return null;
    // one wrapper per store, so that a published file is asked for once per key and app start
    if (publishedFor?.kv !== kv) publishedFor = { kv, store: withPublished(kvBestStore(kv), fetchPublished) };
    return publishedFor.store;
  },
  blocked: () =>
    optimiseBlocked()
      ? "A search of the player is running."
      : guideSession.guide.peek().kind === "running"
        ? "The leveling guide of the player is being made."
        : rankSession.running.peek()
          ? "A skill ranking is running."
          : yieldUniques(),
});

function optimiseBlocked(): boolean {
  return optimise.phase.peek() === "running";
}

effect(() => {
  bestRunning.value = bestSession.running.value;
});

declare global {
  interface Window {
    /** Test hook: the key the rule keeps a result under for a class and tier (what the export workflow names its files by). */
    __plannerBestKey?: (className: string, gearTier: GearTier) => Promise<string>;
  }
}

if (typeof window !== "undefined") {
  window.__plannerBestKey = async (className, gearTier) => {
    const identity = await deps.identity();
    return bestKey(identity.commit, identity.rulesId, className, gearTier);
  };
}
