// The second version of the best build: the winner wearing the unique items that help it most. This is the stage that follows
// the choice of the winner (plan `docs/plan/M6-uniques.md`, U4). Every step is the engine's: the job "Unique items" measures
// (`deps.uniques.measure`), `session.setUnique` wears, Optimise and Apply fill the tree. The pure parts (which item next, when the
// version is valid) are in `rule.ts`. Nothing here reads the clock for a decision (`deps.now` only times the stage) and every
// search has a fixed budget, so two runs give the same version.
import {
  CLOCK_STOP_SENTENCE,
  NO_UNIQUE_BETTER,
  nextUnique,
  RULE_BUDGET,
  UNIQUES_ATTEMPTS,
  UNIQUES_MAX,
  type UniqueChoice,
  uniqueId,
  uniquesInvalid,
} from "./rule";
import type { BestDeps, BestOutcome, BuildNumbers, Snapshot } from "./run";

/** One row of the job "Unique items" as far as the rule needs it. */
export interface UniqueRowInfo extends UniqueChoice {
  damageChange: number | null;
  /** The reason the row's fit failed (the verdict is then "no"). */
  error?: string;
}

/** What the rule needs of the unique-item job and the working build; wired in `engine/best-wiring.ts`. */
export interface UniqueDeps {
  /** Puts the build of the snapshot into the working entry, fitted; the numbers of the build then. */
  open(snapshot: Snapshot): Promise<BestOutcome<BuildNumbers>>;
  /** Measures the unique items on the build in the working entry (the job "Unique items"); its rows. */
  measure(onProgress: (done: number, total: number) => void): Promise<BestOutcome<UniqueRowInfo[]>>;
  /** Wears an item in a place (a fit follows) and waits until the build has its numbers. */
  wear(slot: string, name: string): Promise<BestOutcome<BuildNumbers>>;
  /** Puts the working build away and shows the build that was open before the stage again, fitted (a stage that never opened one: nothing). */
  close(): Promise<void>;
  /** The items the working build wears and how much Strength, Dexterity and Intelligence it lacks (the sum). */
  state(): { worn: UniqueItem[]; missing: number };
}

export interface UniqueItem {
  slot: string;
  name: string;
}

/** The second version as the result keeps it. */
export interface UniquesVersion {
  /** "Best Witch: Skill (Ascendancy) with unique items", at most 60 characters. */
  buildName: string;
  items: UniqueItem[];
  figure: number;
  damageKind: string | null;
  ehp: number | null;
  /** The comparison figure (see `Measure.compare`). */
  compare: number;
  totalDps: number | null;
  /** The build's code (Path of Building's export). */
  code: string | null;
  /** Seconds the stage took (not part of the plain result's `seconds`). */
  seconds: number;
  /** What the stage tried and how each step ended (for the one who reads the file; not used by the app). */
  trail?: UniquesTrail;
}

/** No second version: the sentence says why. */
export interface UniquesNone {
  none: string;
  seconds: number;
  trail?: UniquesTrail;
}

/** One item the stage tried to wear, and what came of it. */
export interface UniqueAttempt {
  slot: string;
  name: string;
  /** The verdict of its row: "better" or "attributes". */
  verdict: string;
  /** "worn", "fit failed", "search failed", "attributes missing" (after the search), "put back" (it could not be undone). */
  outcome: string;
  /** The message of a failure, or how many attributes were missing. */
  detail?: string;
}

/** How one measurement of the unique items ended. */
export interface UniqueMeasurement {
  /** How many items were worn when it was asked. */
  worn: number;
  /** How often it was asked (more than once when it ended without a stop). */
  tries: number;
  ok: boolean;
  /** The error of the last try when it did not end well. */
  error?: string;
  rows?: number;
  better?: number;
  attributes?: number;
  /** Rows whose fit failed, with the first error. */
  failedRows?: number;
  firstError?: string;
}

export interface UniquesTrail {
  measurements: UniqueMeasurement[];
  attempts: UniqueAttempt[];
  /** How the last search ended and which state the version is: a sentence. */
  final: string;
  /** How many searches of the stage ended by their safety clock (the stage then fails, nothing is kept). */
  clockStops: number;
  /** Seconds each search of the stage took (to see how close a slow device comes to a clock); information only. */
  searchSeconds: number[];
  /** The same per round of each search: the safety clock counts per round, so this is what would have met it. */
  roundSeconds: number[][];
  /** The parts of each round of each search (information only; absent in a trail written before it was recorded). */
  roundParts?: NonNullable<BuildNumbers["roundParts"]>[];
}

export type WithUniques = UniquesVersion | UniquesNone;

export const isUniquesVersion = (v: WithUniques | undefined): v is UniquesVersion =>
  v !== undefined && !("none" in v);

/** The row the version's build is kept under in the store, next to the winner's. */
export const uniquesRowKey = (winnerRow: string): string => `${winnerRow}|uniques`;

/** "Best Witch: Skill (Ascendancy)" and " with unique items", at most 60 characters. */
export function uniquesBuildName(plain: string): string {
  const suffix = " with unique items";
  return plain.length + suffix.length <= 60
    ? `${plain}${suffix}`
    : `${plain.slice(0, 60 - suffix.length - 1)}…${suffix}`;
}

export interface UniquesInput {
  deps: BestDeps & { uniques: UniqueDeps };
  /** The winner's plain build: the stage starts from it and puts it back when a step does not hold. */
  plain: { snapshot: Snapshot; name: string; compare: number };
  /** The ratio of all minions to one for a per-minion skill (see `Candidate.minionRatio`); null otherwise. */
  minionRatio: number | null;
  /** `ehpThreshold` of the final round. */
  threshold: number | null;
  stopped: () => boolean;
  /** Reports a step of the stage: the sentence and the number of items worn so far. */
  show: (text: string, worn: number, measuring?: { done: number; total: number }) => void;
}

export type UniquesEnd =
  | { kind: "stopped" }
  /** A search of the stage ended by its safety clock: nothing is kept, the sentence says why. */
  | { kind: "failed"; message: string }
  | { kind: "done"; withUniques: WithUniques; snapshot: Snapshot | null };

/** How often a measurement that failed without a stop is asked again. */
const MEASURE_RETRIES = 2;

const message = (e: string): string => e.split("\n")[0] ?? "";

/** A state of the working build that passes every check: what the version falls back to when a later step does not hold. */
interface ValidState {
  numbers: BuildNumbers;
  items: UniqueItem[];
  snapshot: Snapshot;
  code: string | null;
  /** How many items it wears. */
  count: number;
}

/**
 * Wears unique items on the winner, one after the other: measure, wear the item with the largest damage gain (a `better` row,
 * else an `attributes` row), measure again; at most `UNIQUES_MAX` items. An `attributes` row is kept only when Optimise
 * leaves nothing missing, else the build before it is put back and the item is never tried again. At the end Optimise once and
 * the check of the version; when that does not hold, the version is the last state that did (the items worn before it). No
 * search of the stage has a clock that matters (`RULE_BUDGET`); one that still ends by it fails the stage. A failure leaves the
 * plain result as it is and says why in `none`; the trail says what was tried.
 */
export async function wearUniques(input: UniquesInput): Promise<UniquesEnd> {
  const { deps, plain, stopped, show } = input;
  const u = deps.uniques;
  const t0 = deps.now();
  const seconds = (): number => Math.round((deps.now() - t0) / 100) / 10;
  const trail: UniquesTrail = {
    measurements: [],
    attempts: [],
    final: "",
    clockStops: 0,
    searchSeconds: [],
    roundSeconds: [],
    roundParts: [],
  };
  const none = (reason: string): UniquesEnd => ({
    kind: "done",
    withUniques: { none: reason, seconds: seconds(), trail },
    snapshot: null,
  });
  const clockStop = (): UniquesEnd => ({ kind: "failed", message: CLOCK_STOP_SENTENCE });
  /** Optimise and Apply; `clock` is true when the search ended by its safety clock. */
  const optimiseAndApply = async (): Promise<
    { ok: true; numbers: BuildNumbers; clock: false } | { ok: false; error: string; clock: boolean }
  > => {
    const tSearch = deps.now();
    const found = await deps.optimise(RULE_BUDGET, { rounds: true });
    trail.searchSeconds.push(Math.round((deps.now() - tSearch) / 100) / 10);
    if (!found.ok) return { ok: false, error: found.error, clock: false };
    trail.roundSeconds.push(found.value.roundSeconds ?? []);
    trail.roundParts?.push(found.value.roundParts ?? []);
    if (found.value.stoppedEarly === true) {
      trail.clockStops++;
      return { ok: false, error: CLOCK_STOP_SENTENCE, clock: true };
    }
    if (stopped()) return { ok: false, error: "The run was cancelled.", clock: false };
    const applied = await deps.apply();
    return applied.ok ? { ok: true, numbers: applied.value, clock: false } : { ...applied, clock: false };
  };
  const compareOf = (n: BuildNumbers): number =>
    input.minionRatio !== null ? n.figure * input.minionRatio : n.figure;
  const invalidity = (n: BuildNumbers, missing: number): string | null =>
    uniquesInvalid({
      compare: compareOf(n),
      ehp: n.ehp,
      plainCompare: plain.compare,
      threshold: input.threshold,
      missing,
    });

  show("Unique items: opening the winner", 0);
  const opened = await u.open(plain.snapshot);
  if (stopped()) return { kind: "stopped" };
  if (!opened.ok) return none(`The unique items could not be tried: ${message(opened.error)}`);

  const usedSlots = new Set<string>();
  const tried = new Set<string>();
  let worn = 0;
  let valid: ValidState | null = null;
  /** Remembers the working build as a state to fall back to when it passes every check. */
  const remember = async (numbers: BuildNumbers): Promise<void> => {
    const state = u.state();
    if (invalidity(numbers, state.missing) !== null) return;
    const snap = await deps.snapshot();
    if (snap)
      valid = {
        numbers,
        items: state.worn.map((i) => ({ slot: i.slot, name: i.name })),
        snapshot: snap.snapshot,
        code: snap.code,
        count: state.worn.length,
      };
  };
  for (let attempt = 0; attempt < UNIQUES_ATTEMPTS && worn < UNIQUES_MAX; attempt++) {
    show("Unique items: measuring", worn, { done: 0, total: 0 });
    // a measurement that ends without anyone stopping it (the job gives way to another one, or the build on screen changed
    // while it ran) is asked again; what it found before is kept, so the second ask is short
    let measured = await u.measure((done, total) => show("Unique items: measuring", worn, { done, total }));
    let tries = 1;
    for (let again = 0; again < MEASURE_RETRIES && !measured.ok && !stopped(); again++) {
      tries++;
      measured = await u.measure((done, total) => show("Unique items: measuring", worn, { done, total }));
    }
    if (stopped()) return { kind: "stopped" };
    if (!measured.ok) {
      trail.measurements.push({ worn, tries, ok: false, error: message(measured.error) });
      if (worn === 0) return none(`The unique items could not be measured: ${message(measured.error)}`);
      break;
    }
    const failedRows = measured.value.filter((r) => r.error !== undefined);
    trail.measurements.push({
      worn,
      tries,
      ok: true,
      rows: measured.value.length,
      better: measured.value.filter((r) => r.verdict === "better").length,
      attributes: measured.value.filter((r) => r.verdict === "attributes").length,
      ...(failedRows.length > 0 && { failedRows: failedRows.length, firstError: failedRows[0]?.error }),
    });
    const pick = nextUnique(measured.value, usedSlots, tried);
    if (!pick) break;
    show(`Unique items: wearing ${worn + 1} of at most ${UNIQUES_MAX}`, worn);
    const before = await deps.snapshot();
    if (!before) return none("The build could not be read before an item was worn.");
    tried.add(uniqueId(pick.slot, pick.name));
    const attemptOf = (outcome: string, detail?: string): void => {
      trail.attempts.push({
        slot: pick.slot,
        name: pick.name,
        verdict: pick.verdict,
        outcome,
        ...(detail !== undefined && { detail }),
      });
    };
    // an item that does not hold (the fit fails, or Optimise leaves a requirement open) is taken off by putting the build back
    const putBack = async (): Promise<boolean> => {
      const back = await u.open(before.snapshot);
      return back.ok;
    };
    const wornNow = await u.wear(pick.slot, pick.name);
    if (stopped()) return { kind: "stopped" };
    if (!wornNow.ok) {
      attemptOf("fit failed", message(wornNow.error));
      if (!(await putBack())) return none("The build could not be put back after an item failed.");
      continue;
    }
    let numbers = wornNow.value;
    if (pick.verdict === "attributes") {
      show(`Unique items: searching the tree for item ${worn + 1}`, worn);
      const filled = await optimiseAndApply();
      if (stopped()) return { kind: "stopped" };
      if (!filled.ok && filled.clock) return clockStop();
      const missing = u.state().missing;
      if (!filled.ok || missing > 0) {
        attemptOf(
          filled.ok ? "attributes missing" : "search failed",
          filled.ok ? `${missing} missing after the search` : message(filled.error),
        );
        if (!(await putBack())) return none("The build could not be put back after an item failed.");
        continue;
      }
      numbers = filled.numbers;
    }
    attemptOf("worn", u.state().missing > 0 ? `${u.state().missing} attributes missing` : undefined);
    usedSlots.add(pick.slot);
    worn++;
    await remember(numbers);
  }
  if (worn === 0) {
    trail.final = "No item was worn.";
    return none(NO_UNIQUE_BETTER);
  }

  show("Unique items: searching the final tree", worn);
  const final = await optimiseAndApply();
  if (stopped()) return { kind: "stopped" };
  if (!final.ok && final.clock) return clockStop();
  show("Unique items: checking the version", worn);
  const state = u.state();
  const finalNumbers = final.ok ? final.numbers : null;
  const reason = final.ok
    ? invalidity(final.numbers, state.missing)
    : `The build with unique items could not be finished: ${message(final.error)}`;
  const version = (
    n: BuildNumbers,
    items: UniqueItem[],
    snapshot: Snapshot,
    code: string | null,
  ): UniquesEnd => ({
    kind: "done",
    withUniques: {
      buildName: uniquesBuildName(plain.name),
      items: items.map((i) => ({ slot: i.slot, name: i.name })),
      figure: n.figure,
      damageKind: n.damageKind,
      ehp: n.ehp,
      compare: compareOf(n),
      totalDps: n.totalDps,
      code,
      seconds: seconds(),
      trail,
    },
    snapshot,
  });
  if (reason === null && finalNumbers) {
    const snap = await deps.snapshot();
    if (!snap) return none("The build with unique items could not be read.");
    trail.final = `The final search held: ${state.worn.length} items.`;
    return version(finalNumbers, state.worn, snap.snapshot, snap.code);
  }
  // the last search did not hold: the version is the last state that did, not nothing
  const kept = valid as ValidState | null;
  if (kept) {
    trail.final = `The final search did not hold (${reason}); the version is the state with ${kept.count} items before it.`;
    return version(kept.numbers, kept.items, kept.snapshot, kept.code);
  }
  trail.final = `The final search did not hold (${reason}) and no earlier state was valid.`;
  return none(reason ?? NO_UNIQUE_BETTER);
}
