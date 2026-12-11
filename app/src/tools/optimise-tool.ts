import { damageKeyOf } from "../engine/figure";
import type { RunGoal } from "../optimizer";
import { rechosenOf } from "../optimizer/requirements";
import { points } from "../tree/build";
import { type Proposal, plainMessage } from "../ui/optimise";
import { gainText, stepGain } from "../ui/order-rows";
import { rechooseText } from "../ui/progress-text";
import {
  requirementsChosenText,
  requirementsRechosenText,
  requirementsShortText,
  shownMissing,
} from "../ui/requirements";
import { barNumbers, damageFields, describeNodes, KIND_SENTENCE, sourceLine } from "./common";
import type { JsonValue } from "./schema";
import { type Tool, type ToolDeps, ToolError } from "./types";
import { CALL_AGAIN_SENTENCE, onNudge, TOOL_WAIT_SECONDS } from "./waiting";

const GOALS: Record<string, RunGoal> = { damage: "damage", defence: "defence", both: "balanced" };

/** What a waiting assistant must know when the run outlasts the wait. */
const RUNNING_NOTE =
  "The search goes on between calls: keep calling optimise with the same goal until the answer has a proposal. " +
  "A made build is searched in up to three rounds, so a run can take a minute or more on a desktop and longer on a phone.";

/** The goal of the search a tool started and has not yet answered, per optimiser: the tools are made again for a request. */
const pendingGoals = new WeakMap<object, RunGoal | null>();

export function optimiseTool(deps: ToolDeps): Tool {
  const held = deps.optimise as object;
  let pending: RunGoal | null = pendingGoals.get(held) ?? null;
  const remember = (goal: RunGoal | null): void => {
    pending = goal;
    pendingGoals.set(held, goal);
  };

  /** Waits until the search is no longer running, for at most the wait of a tool or until another request arrives. */
  const waitForSearch = (): Promise<void> =>
    new Promise<void>((resolve) => {
      let done = false;
      let stop: (() => void) | undefined;
      let unhook: (() => void) | undefined;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        stop?.();
        unhook?.();
        resolve();
      };
      timer = setTimeout(finish, deps.searchWaitMs ?? TOOL_WAIT_SECONDS * 1000);
      stop = deps.optimise.phase.subscribe((phase) => {
        if (phase !== "running") finish();
      });
      if (done) stop();
      else unhook = onNudge(finish);
    });

  /** The state of the search the tool started: still running, a proposal, or an error sentence. */
  const answerPending = (goal: RunGoal): JsonValue => {
    const optimise = deps.optimise;
    const phase = optimise.phase.peek();
    if (phase === "running") {
      const run = optimise.run?.peek();
      const round = optimise.round?.peek();
      const where =
        run?.kind === "searching"
          ? run.rechoose
            ? rechooseText(run.rechoose.calculations)
            : "searching"
          : run?.kind === "done"
            ? "checking the result"
            : "preparing";
      return {
        status: "running",
        goal: goal === "balanced" ? "both" : goal,
        step: `${round ? (round.last ? "Last pass: " : `Round ${round.at} of up to ${round.of}: `) : ""}${where}`,
        note: RUNNING_NOTE,
      };
    }
    remember(null);
    if (phase === "notice") throw new ToolError(plainMessage(optimise.notice.peek()) || "The search failed.");
    const proposal = optimise.proposal.peek();
    if (phase !== "proposal" || !proposal) throw new ToolError("The search was stopped before it ended.");
    return describeProposal(deps, proposal);
  };

  return {
    name: "optimise",
    description:
      "Starts the same search as the Optimise button, waits for it and returns the proposal the " +
      "panel shows: the gain for the goal in per cent, the numbers before and after, the keystones and notables it adds and " +
      'removes by name (small passives only counted) and the passive points it uses. The goal is "damage", "defence" or ' +
      '"both". A made build is searched in up to three rounds until its gear, Support Gems and helper skills fit the tree, so a run ' +
      `can take a minute or more: the call waits up to ${TOOL_WAIT_SECONDS} seconds and then answers { status: "running", step, note }; ` +
      "the search goes on, keep calling with the same goal until the answer has the proposal. `step` names the round " +
      "(up to three) and what it does; the answer has no count, because the length of a round depends on the build. " +
      CALL_AGAIN_SENTENCE +
      " " +
      "The proposal is shown on screen and is NOT applied by this tool: call apply_proposal to apply it (with its " +
      "proposalId, or one of the other proposals listed), or tell the player it is waiting for a click. " +
      "Fails with a sentence when a search of the player or the making of the leveling guide (get_guide) already runs, or when the engine is off or no build with numbers is loaded. " +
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
      const goal = GOALS[String(input.goal)] as RunGoal;
      // a search this tool started goes on between calls: the next call waits for it and answers it
      if (pending !== null) {
        const phase = optimise.phase.peek();
        if (phase === "running" || phase === "proposal" || phase === "notice") {
          if (phase === "running") await waitForSearch();
          return answerPending(pending);
        }
        remember(null);
      }
      // a new build shows numbers before its gear and gems are chosen; a search started then would stop at that change
      if (deps.buildSettled && !(await deps.buildSettled()))
        throw new ToolError(
          "The build is still being made: its gear and gems are being chosen. Ask again in a moment.",
        );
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
      optimise.goal.value = goal;
      if (optimise.phase.peek() !== "setup") optimise.open();
      optimise.start();
      remember(goal);
      await waitForSearch();
      return answerPending(goal);
    },
  };
}

/** What the proposal does for the attributes the skill and the gear need, in the words the panel uses; nothing when it does nothing. */
function requirementFields(p: Proposal): { [key: string]: JsonValue } {
  const r = p.result.requirements;
  const changes = rechosenOf(p.base, p.result.state);
  const rechosen = requirementsRechosenText(changes);
  // from the numbers the proposal shows (the fit's for a made build), not the search's own
  const missing = shownMissing(p.result.stats, r?.missing);
  const short = missing ? requirementsShortText(missing) : null;
  const chosen = r ? requirementsChosenText(r.chosen) : null;
  if (!rechosen && !short && !chosen) return {};
  return {
    requirements: {
      ...(chosen && { pointsText: chosen }),
      ...(rechosen && {
        rechosenText: rechosen,
        rechosen: changes.map((x) => ({ from: x.from, to: x.to, nodes: x.count })),
      }),
      ...(short && { stillMissing: short }),
    },
  };
}

function describeProposal(deps: ToolDeps, p: Proposal): JsonValue {
  const graph = deps.graph();
  if (!graph) throw new ToolError("The passive tree is not loaded yet.");
  const { baseStats, stats } = p.result;
  const damageKey = damageKeyOf(baseStats);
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
    ...requirementFields(p),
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
    ...(p.filled && {
      filledPoints: p.filled.points,
      filledFor: p.filled.figure === "defence" ? "effective hit points" : "damage",
      filledNote:
        "These points raise the other figure, not the goal's; no gain for the goal is claimed for them.",
    }),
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
