import { useState } from "preact/hooks";
import { freePassivePoints, optimise } from "../engine/app-session";
import { damageKeyOf, damageLabel } from "../engine/figure";
import { attributeGaps, type RunGoal, type RunState, rechosenOf } from "../optimizer";
import { GOAL_NOTE, type KeptOrder, MOVABLE_CHOICES, type Proposal, stepsOf } from "./optimise";
import {
  branchFigureText,
  CANDIDATE_LABEL,
  candidateFigureText,
  gainText,
  gainTone,
  pointsLabel,
  pointsLineText,
  pointsWord,
  stepCost,
  stepGain,
  stepTitle,
  takebackRow,
} from "./order-rows";
import { NO_PINS, pins, pinsText } from "./pins";
import { bestIsZero, bestText, checkingText, preparingText, rechooseText, roundText } from "./progress-text";
import {
  requirementsChosenText,
  requirementsRechosenText,
  requirementsShortText,
  shownMissing,
} from "./requirements";
import { changedRows } from "./stat-pairs";
import { graph } from "./state";

const GOALS: readonly { goal: RunGoal; label: string }[] = [
  { goal: "damage", label: "Damage" },
  { goal: "defence", label: "Defence" },
  { goal: "balanced", label: "Both" },
];

const plural = (n: number, word: string): string =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;

/** `Tried 1,240 trees`. */
export function triedText(evaluations: number): string {
  return `Tried ${plural(evaluations, "tree")}`;
}

/** The line for points that went to the other figure because no take raised the goal's: it names no gain for them. */
export function filledText(filled: { points: number; figure: "defence" | "damage" }): string {
  const what = filled.figure === "defence" ? "survival" : "damage";
  return `${plural(filled.points, "point")} went into ${what}, because no node raised your goal. They add no gain for it.`;
}

/** The headline of a proposal: `8 nodes added, 3 removed`. */
export function proposalHeadline(added: number, removed: number): string {
  return `${plural(added, "node")} added, ${removed.toLocaleString("en-US")} removed`;
}

function Choice<T extends string | number>(props: {
  value: T;
  current: T;
  label: string;
  testId: string;
  onChoose: (v: T) => void;
}) {
  const on = props.value === props.current;
  return (
    // biome-ignore lint/a11y/useSemanticElements: a styled button row, not a form control
    <button
      type="button"
      role="radio"
      aria-checked={on}
      class={on ? "" : "secondary"}
      data-testid={props.testId}
      onClick={() => props.onChoose(props.value)}
    >
      {props.label}
    </button>
  );
}

function Setup() {
  const free = freePassivePoints.value;
  const movable = optimise.movable.value;
  const idle = free === 0 && movable === 0;
  const marks = pinsText(pins.value);
  return (
    <>
      {marks && (
        <p class="optimise-pins" data-testid="pins-line">
          <span>{marks}</span>
          <button
            type="button"
            class="secondary"
            data-testid="pins-clear"
            onClick={() => {
              pins.value = NO_PINS;
            }}
          >
            Clear
          </button>
        </p>
      )}
      <div class="optimise-field">
        <span class="optimise-label" id="optimise-goal-label">
          Improve
        </span>
        <div class="optimise-choices" role="radiogroup" aria-labelledby="optimise-goal-label">
          {GOALS.map((g) => (
            <Choice
              key={g.goal}
              value={g.goal}
              current={optimise.goal.value}
              label={g.label}
              testId={`optimise-goal-${g.goal}`}
              onChoose={(v) => {
                optimise.goal.value = v;
              }}
            />
          ))}
        </div>
        <p class="optimise-help" data-testid="optimise-goal-note">
          {GOAL_NOTE[optimise.goal.value]}
        </p>
      </div>
      <div class="optimise-field">
        <span class="optimise-label" id="optimise-move-label">
          Points
        </span>
        <p class="optimise-line" data-testid="optimise-free">
          {`${plural(free, "free point")} to spend`}
        </p>
        <div class="optimise-moves">
          <span id="optimise-move-name">May move</span>
          <div class="optimise-choices" role="radiogroup" aria-labelledby="optimise-move-name">
            {MOVABLE_CHOICES.map((n) => (
              <Choice
                key={n}
                value={n}
                current={movable}
                label={n === 0 ? "None" : String(n)}
                testId={`optimise-move-${n}`}
                onChoose={(v) => {
                  optimise.movable.value = v;
                }}
              />
            ))}
          </div>
        </div>
        <p class="optimise-help">
          How many of your allocated points the search may take back and spend elsewhere.
        </p>
      </div>
      {idle && (
        <p class="optimise-help" data-testid="optimise-idle">
          Nothing to do: no free points and nothing may be moved.
        </p>
      )}
      <div class="optimise-buttons optimise-sticky">
        <button type="button" data-testid="optimise-start" disabled={idle} onClick={() => optimise.start()}>
          Start
        </button>
      </div>
    </>
  );
}

function Running(props: { run: RunState }) {
  const { run } = props;
  const searching = run.kind === "searching" ? run : null;
  const best = searching
    ? bestText(optimise.goal.value, searching.bestScore, {
        best: searching.bestStats ?? null,
        base: searching.baseStats ?? null,
      })
    : null;
  const checkingResult = run.kind === "done";
  const round = optimise.round.value;
  const share = checkingResult ? 1 : (searching?.budgetShare ?? 0);
  return (
    <>
      <div class="optimise-status" role="status" data-testid="optimise-status">
        {searching ? (
          <>
            <p class="optimise-line" data-testid="optimise-tried">
              {roundText(
                round,
                searching.rechoose
                  ? rechooseText(searching.rechoose.calculations)
                  : triedText(searching.evaluations),
              )}
            </p>
            {best && (
              <p
                class={bestIsZero(best) ? "optimise-line" : "optimise-line optimise-best"}
                data-testid="optimise-best"
              >
                {best}
              </p>
            )}
          </>
        ) : run.kind === "done" ? (
          <p class="optimise-line" data-testid="optimise-checking">
            {roundText(round, checkingText(optimise.checking.value))}
          </p>
        ) : (
          <p class="optimise-line" data-testid="optimise-preparing">
            {roundText(round, run.kind === "preparing" ? preparingText(run) : "Preparing")}
          </p>
        )}
      </div>
      <div
        class="optimise-bar"
        role="progressbar"
        aria-label={checkingResult ? "Checking the result" : "Trees tried"}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
      >
        <div class="optimise-bar-fill" style={{ width: `${share * 100}%` }} />
      </div>
      <div class="optimise-buttons optimise-sticky">
        <button
          type="button"
          data-testid="optimise-finish"
          disabled={!searching}
          onClick={() => optimise.finish()}
        >
          Stop and show the best so far
        </button>
        <button
          type="button"
          class="secondary"
          data-testid="optimise-cancel"
          onClick={() => optimise.cancel()}
        >
          Cancel
        </button>
      </div>
    </>
  );
}

/** "Show the order": the new nodes as numbered steps, strongest gain per point first. */
function OrderSection(props: { proposal: Proposal }) {
  const { proposal } = props;
  const state = optimise.order.value;
  const g = graph.value;
  if (state.phase === "working") {
    return (
      <p class="optimise-line" role="status" data-testid="optimise-order-working">
        {`Working out the order: ${state.done} of ${state.total}`}
      </p>
    );
  }
  if (state.phase !== "ready" || !g) {
    return (
      <>
        {state.phase === "failed" && (
          <p class="optimise-failed" role="alert" data-testid="optimise-order-failed">
            {state.message}
          </p>
        )}
        <div class="optimise-buttons optimise-order-button">
          <button
            type="button"
            class="secondary"
            data-testid="optimise-order"
            onClick={() => optimise.showOrder()}
          >
            Show the order
          </button>
        </div>
      </>
    );
  }
  return (
    <OrderList
      order={{
        result: state.result,
        goal: proposal.goal,
        baseStats: proposal.result.baseStats,
        removed: optimise.shown.value.removed.length,
      }}
      selectable
    />
  );
}

/** The steps of an order, with the takeback row. `selectable`: a step can be shown alone on the tree. */
function OrderList(props: { order: KeptOrder; selectable: boolean }) {
  const g = graph.value;
  const { result, goal, baseStats, removed } = props.order;
  if (!g) return null;
  const steps = stepsOf(result);
  const damageKey = damageKeyOf(baseStats);
  const selected = optimise.selectedStep.value;
  const takeback = takebackRow(removed, goal, baseStats, result.startStats, damageKey);
  // the first step is measured against the tree after the takebacks
  let previous = result.startStats ?? baseStats;
  const items = steps.map((step, index) => {
    const ascendancy = index >= result.passive.length;
    const gain = stepGain(goal, previous, step.stats, damageKey);
    previous = step.stats;
    const title = stepTitle(g, step);
    return { step, index, ascendancy, gain, title };
  });
  const cells = (item: (typeof items)[number]) => (
    <>
      <span class="optimise-step-points">
        {pointsLabel(item.step, stepCost(g, item.step), item.ascendancy)}
      </span>
      <span class="optimise-step-name">
        {item.title.name}
        {item.title.onTheWay > 0 && (
          <span class="optimise-step-way">{` + ${item.title.onTheWay} on the way`}</span>
        )}
      </span>
      <span class={`optimise-change ${gainTone(item.gain)}`}>{gainText(item.gain)}</span>
    </>
  );
  const row = (item: (typeof items)[number]) => (
    <li key={item.index}>
      {props.selectable ? (
        <button
          type="button"
          class="optimise-step"
          data-testid="optimise-order-step"
          aria-pressed={selected === item.index}
          onClick={() => {
            optimise.selectedStep.value = selected === item.index ? null : item.index;
          }}
        >
          {cells(item)}
        </button>
      ) : (
        <div class="optimise-step" data-testid="optimise-order-step">
          {cells(item)}
        </div>
      )}
    </li>
  );
  const passive = items.filter((i) => !i.ascendancy);
  const ascendancy = items.filter((i) => i.ascendancy);
  return (
    <div class="optimise-order">
      <p class="optimise-help">You get about one point per level, and more from quests.</p>
      {takeback && (
        <p class="optimise-takeback" data-testid="optimise-takeback">
          <span>{takeback.text}</span>
          <span class={`optimise-change ${takeback.tone}`}>{takeback.gain}</span>
        </p>
      )}
      <div class="optimise-order-list" data-testid="optimise-order-list">
        <ol>{passive.map(row)}</ol>
        {ascendancy.length > 0 && (
          <>
            <p class="optimise-order-heading">Ascendancy</p>
            <ol>{ascendancy.map(row)}</ol>
          </>
        )}
      </div>
    </div>
  );
}

/** `12 of 24 points used`, or the warning when the composed tree needs more points than there are. */
function PointsLine() {
  const line = optimise.pointsLine.value;
  if (!line) return null;
  return (
    <p
      class={line.over > 0 ? "optimise-short" : "optimise-help"}
      role={line.over > 0 ? "alert" : undefined}
      data-testid="optimise-points"
      data-over={line.over > 0}
    >
      {pointsLineText(line)}
    </p>
  );
}

/** The proposal as branches: a switch, the name (tap to see it on the tree), the points and what it is worth. */
function BranchList(props: { proposal: Proposal }) {
  const { proposal } = props;
  const list = optimise.branches.value;
  const off = optimise.rejected.value;
  const comp = optimise.composition.value;
  if (list.length === 0) return null;
  const figureOf = (key: string) => comp?.figures.get(key) ?? null;
  const byFigure = (a: (typeof list)[number], b: (typeof list)[number]) =>
    (figureOf(`${b.kind}:${b.nodes[0]}`)?.goal ?? Number.NEGATIVE_INFINITY) -
    (figureOf(`${a.kind}:${a.nodes[0]}`)?.goal ?? Number.NEGATIVE_INFINITY);
  const added = list.filter((b) => b.kind === "added").sort(byFigure);
  const removed = list.filter((b) => b.kind === "removed");
  const row = (b: (typeof list)[number]) => {
    const key = `${b.kind}:${b.nodes[0]}`;
    return (
      <li key={key} class="optimise-branch" data-testid="optimise-branch" data-kind={b.kind}>
        <label class="optimise-switch">
          <input
            type="checkbox"
            class="optimise-switch-input"
            checked={!off.has(key)}
            aria-label={b.name}
            data-testid="optimise-branch-switch"
            onChange={() => optimise.toggleBranch(key)}
          />
        </label>
        <button
          type="button"
          class="optimise-branch-name"
          data-testid="optimise-branch-name"
          onClick={() => optimise.focusBranch(key)}
        >
          {b.name}
        </button>
        <span class="optimise-branch-points">{pointsWord(b.points)}</span>
        <span
          class={`optimise-branch-figure ${gainTone(figureOf(key)?.goal ?? null)}`}
          data-testid="optimise-branch-figure"
        >
          {branchFigureText(proposal.goal, figureOf(key))}
        </span>
      </li>
    );
  };
  return (
    <div class="optimise-branches" data-testid="optimise-branches" aria-busy={comp?.computing === true}>
      <ul>{added.map(row)}</ul>
      {removed.length > 0 && (
        <>
          <p class="optimise-order-heading">Points come from</p>
          <ul>{removed.map(row)}</ul>
        </>
      )}
    </div>
  );
}

/** The proposals of the search: a radio group of two or three choices with their two figures each. */
function CandidateChoice(props: { proposal: Proposal }) {
  const rows = optimise.candidates.value;
  const chosen = optimise.chosenKind.value;
  const busy = optimise.choosing.value;
  if (!rows) return null;
  return (
    <div
      class="optimise-candidates"
      role="radiogroup"
      aria-label="Proposals"
      data-testid="candidates"
      aria-busy={busy}
    >
      {rows.map((r) => (
        // biome-ignore lint/a11y/useSemanticElements: a styled button row, not a form control
        <button
          key={r.kind}
          type="button"
          role="radio"
          aria-checked={chosen === r.kind}
          class={chosen === r.kind ? "optimise-candidate on" : "optimise-candidate secondary"}
          data-testid={`candidate-${r.kind}`}
          disabled={busy}
          onClick={() => optimise.chooseCandidate(r.kind)}
        >
          <span class="optimise-candidate-name">{CANDIDATE_LABEL[r.kind]}</span>
          <span class="optimise-candidate-figure">{candidateFigureText(props.proposal.goal, r)}</span>
        </button>
      ))}
    </div>
  );
}

function StoppedEarly() {
  return (
    <p class="optimise-line" data-testid="optimise-stopped-early">
      Stopped early; a faster device may find more.
    </p>
  );
}

function ProposalView(props: { proposal: Proposal }) {
  const { proposal } = props;
  if (proposal.empty) {
    return (
      <>
        <p class="optimise-line" data-testid="optimise-empty">
          No better tree found. Your tree is already good for this goal within the points given.
        </p>
        {proposal.result.stoppedEarly && <StoppedEarly />}
        <div class="optimise-buttons">
          <button type="button" data-testid="optimise-empty-close" onClick={() => optimise.close()}>
            Close
          </button>
        </div>
      </>
    );
  }
  const comp = optimise.composition.value;
  const changed = optimise.rejected.value.size > 0;
  const totals = comp?.totals ?? proposal.result.stats;
  const rows = changedRows(proposal.result.baseStats, totals);
  const requirements = proposal.result.requirements;
  // the attribute points the search chose belong to the proposal as made; with switches the engine's answer counts
  const spentText = requirements && !changed ? requirementsChosenText(requirements.chosen) : null;
  // what the proposal changes in the nodes the build holds, read from the trees: a later round's own report knows only its round
  const rechosenText = requirementsRechosenText(
    rechosenOf(proposal.base, optimise.composed.value ?? proposal.result.state),
  );
  // what the shown numbers still lack (the fit's for a made build); the search's own count only where they carry no figures
  const shownGap = shownMissing(totals, requirements?.missing);
  const shortText = changed
    ? requirementsShortText(attributeGaps(totals))
    : shownGap
      ? requirementsShortText(shownGap)
      : null;
  const shown = optimise.shown.value;
  const over = (optimise.pointsLine.value?.over ?? 0) > 0;
  return (
    <>
      <p class="optimise-headline" data-testid="optimise-headline">
        {rechosenText && shown.added.length === 0 && shown.removed.length === 0
          ? "No node added or removed"
          : proposalHeadline(shown.added.length, shown.removed.length)}
      </p>
      {proposal.result.stoppedEarly && <StoppedEarly />}
      {proposal.filled && (
        <p class="optimise-help" data-testid="optimise-filled">
          {filledText(proposal.filled)}
        </p>
      )}
      <CandidateChoice proposal={proposal} />
      <div
        class="optimise-table"
        data-testid="optimise-table"
        aria-busy={comp?.computing === true}
        data-dimmed={comp?.computing === true}
      >
        {rows.map((r) => (
          <div class="optimise-row" key={r.key} data-testid={`optimise-row-${r.key}`}>
            <span class="optimise-row-label">
              {r.key === "TotalDPS" ? damageLabel(r.label, proposal.result.baseStats) : r.label}
            </span>
            <span class={`optimise-change ${r.direction}`}>{r.change ?? ""}</span>
            <span class="optimise-row-values" data-testid="optimise-row-values">
              {r.before} <span aria-hidden="true">{"→"}</span>
              <span class="sr-only"> to </span> {r.after}
            </span>
          </div>
        ))}
      </div>
      {spentText && (
        <p class="optimise-help" data-testid="optimise-requirements">
          {spentText}
        </p>
      )}
      {rechosenText && (
        <p class="optimise-help" data-testid="optimise-rechosen">
          {rechosenText}
        </p>
      )}
      {shortText && (
        <p class="optimise-short" role="status" data-testid="optimise-requirements-short">
          {shortText}
        </p>
      )}
      <PointsLine />
      <BranchList proposal={proposal} />
      <OrderSection proposal={proposal} />
      <div class="optimise-buttons optimise-sticky">
        <button
          type="button"
          data-testid="optimise-apply"
          disabled={over}
          onClick={() => optimise.applyProposal()}
        >
          Apply
        </button>
        <button
          type="button"
          class="secondary"
          data-testid="optimise-discard"
          onClick={() => optimise.discard()}
        >
          Discard
        </button>
      </div>
    </>
  );
}

/** Card (wide screen) or sheet (narrow screen) over the tree while the optimiser is open. */
export function OptimisePanel() {
  const phase = optimise.phase.value;
  if (phase === "closed") return null;
  const proposal = optimise.proposal.value;
  return (
    <section class="optimise-panel" data-testid="optimise-panel" data-phase={phase} aria-label="Optimise">
      <div class="optimise-head">
        <strong class="optimise-title">Optimise the passive tree</strong>
        <button
          type="button"
          class="secondary optimise-close"
          data-testid="optimise-close"
          aria-label="Close"
          onClick={() => optimise.close()}
        >
          {"×"}
        </button>
      </div>
      {phase === "setup" && <Setup />}
      {phase === "running" && <Running run={optimise.run.value} />}
      {phase === "proposal" && proposal && <ProposalView proposal={proposal} />}
      {phase === "notice" && (
        <>
          <p class="optimise-line" role="status" data-testid="optimise-notice">
            {optimise.notice.value}
          </p>
          <div class="optimise-buttons">
            <button type="button" data-testid="optimise-notice-close" onClick={() => optimise.close()}>
              Close
            </button>
          </div>
        </>
      )}
    </section>
  );
}

/** After Apply: the levelling order stays reachable as a collapsed line until the build changes again. */
export function KeptOrderCard() {
  const kept = optimise.keptOrder.value;
  const [open, setOpen] = useState(false);
  if (!kept) return null;
  return (
    <section class="optimise-kept" data-testid="optimise-kept" aria-label="Levelling order">
      <button
        type="button"
        class="secondary optimise-kept-toggle"
        data-testid="optimise-kept-toggle"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {"Levelling order "}
        <span aria-hidden="true">{open ? "▴" : "▾"}</span>
      </button>
      {open && <OrderList order={kept} selectable={false} />}
    </section>
  );
}
