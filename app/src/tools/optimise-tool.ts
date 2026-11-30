import type { RunGoal } from "../optimizer";
import { points } from "../tree/build";
import { type Proposal, plainMessage } from "../ui/optimise";
import { gainText, stepGain } from "../ui/order-rows";
import { barNumbers, damageFields, describeNodes, KIND_SENTENCE, sourceLine } from "./common";
import type { JsonValue } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";

const GOALS: Record<string, RunGoal> = { damage: "damage", defence: "defence", both: "balanced" };
const DEFAULT_WAIT_MS = 120_000;

/** Waits until the search is no longer running; false when `waitMs` ran out first. */
function untilSearchEnds(deps: ToolDeps, waitMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let stop: (() => void) | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = (ended: boolean) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      stop?.();
      resolve(ended);
    };
    timer = setTimeout(() => finish(false), waitMs);
    stop = deps.optimise.phase.subscribe((phase) => {
      if (phase !== "running") finish(true);
    });
    if (done) stop();
  });
}

export function optimiseTool(deps: ToolDeps): Tool {
  return {
    name: "optimise",
    description:
      "Starts the same search as the Optimise button, waits until the run ends (about 10 to 60 seconds on a desktop, longer on a phone: a made build is searched again, up to three rounds, until its gear, Support Gems and helper skills fit the tree) and returns the proposal the " +
      "panel shows: the gain for the goal in per cent, the numbers before and after, the keystones and notables it adds and " +
      'removes by name (small passives only counted) and the passive points it uses. The goal is "damage", "defence" or ' +
      '"both". The proposal is shown on screen and is NOT applied by this tool: call apply_proposal to apply it (with its ' +
      "proposalId, or one of the other proposals listed), or tell the player it is waiting for a click. " +
      "Fails with a sentence when a search or the making of the leveling guide (get_guide) already runs, or when the engine is off or no build with numbers is loaded. " +
      "How many passive points a level has, and from which level a skill and its supports can be used, is in get_rules and get_skill_rules. " +
      KIND_SENTENCE,
    inputSchema: {
      type: "object",
      properties: {
        goal: {
          type: "string",
          enum: ["damage", "defence", "both"],
          description: "What the search improves: damage, defence (effective hit points) or both together.",
        },
      },
      required: ["goal"],
      additionalProperties: false,
    },
    async run(input) {
      const graph = deps.graph();
      if (!graph || !deps.build()) throw new ToolError("The passive tree is not loaded yet.");
      if (!deps.engineOn())
        throw new ToolError(
          "The calculation engine is off for this game version, so nothing can be optimised.",
        );
      const optimise = deps.optimise;
      if (optimise.phase.peek() === "running")
        throw new ToolError("A search is already running. Wait until it ends, then ask again.");
      if (deps.guide.state.peek().kind === "running")
        throw new ToolError("The leveling guide is being made. Wait until it is ready, then ask again.");
      if (deps.rank.state.peek().kind === "running")
        throw new ToolError(
          "Skills are being ranked (rank_skills). Wait until that is ready, then ask again.",
        );
      if (!deps.stats() || !deps.optimiseAvailable())
        throw new ToolError(
          "There is no build with numbers yet; the player has to import a build or make a new one first.",
        );
      optimise.goal.value = GOALS[String(input.goal)] as RunGoal;
      if (optimise.phase.peek() !== "setup") optimise.open();
      optimise.start();
      const ended = await untilSearchEnds(deps, deps.searchWaitMs ?? DEFAULT_WAIT_MS);
      if (!ended) {
        optimise.cancel();
        throw new ToolError("The search took too long and was stopped.");
      }
      const phase = optimise.phase.peek();
      if (phase === "notice")
        throw new ToolError(plainMessage(optimise.notice.peek()) || "The search failed.");
      const proposal = optimise.proposal.peek();
      if (phase !== "proposal" || !proposal) throw new ToolError("The search was stopped before it ended.");
      return describeProposal(deps, proposal);
    },
  };
}

function describeProposal(deps: ToolDeps, p: Proposal): JsonValue {
  const graph = deps.graph();
  if (!graph) throw new ToolError("The passive tree is not loaded yet.");
  const { baseStats, stats } = p.result;
  const damageKey = baseStats.CombinedDPS ? "CombinedDPS" : "TotalDPS";
  const gain = p.empty ? null : stepGain(p.goal, baseStats, stats, damageKey);
  const rows = deps.optimise.candidates.peek();
  const shownId = deps.optimise.chosenKind.peek() ?? "only";
  const used = points(graph, p.base);
  const usedAfter = points(graph, p.result.state);
  return {
    goal: p.goal === "balanced" ? "both" : p.goal,
    found: !p.empty,
    ...(p.empty && { note: "The search found nothing better than the build as it is." }),
    gainPercent: gain,
    gain: gain === null ? null : gainText(gain),
    ...damageFields(baseStats),
    before: barNumbers(baseStats),
    after: barNumbers(stats),
    added: describeNodes(graph, p.added),
    removed: describeNodes(graph, p.removed),
    points: {
      passive: { before: used.passive.used, after: usedAfter.passive.used, most: p.limits.passive },
      ascendancy: {
        before: used.ascendancy.used,
        after: usedAfter.ascendancy.used,
        most: p.limits.ascendancy,
      },
    },
    proposalId: shownId,
    ...(rows && {
      proposals: rows.map((r, i) => ({
        id: r.kind,
        index: i + 1,
        shown: r.kind === shownId,
        gainForGoalPercent: r.goal,
        gainForTheOtherPercent: r.other,
      })),
    }),
    applied: false,
    status:
      "The proposal is shown on screen; nothing has changed in the build yet. apply_proposal applies it, or the player does with a click.",
    source: sourceLine(deps),
  };
}
