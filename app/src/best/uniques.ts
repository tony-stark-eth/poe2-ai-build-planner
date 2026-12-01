// The second version of the best build: the winner wearing the unique items that help it most. This is the stage that follows
// the choice of the winner (plan `docs/plan/M6-uniques.md`, U4). Every step is the engine's: the job "Unique items" measures
// (`deps.uniques.measure`), `session.setUnique` wears, Optimise and Apply fill the tree. The pure parts (which item next, when the
// version is valid) are in `rule.ts`. Nothing here reads the clock for a decision (`deps.now` only times the stage) and every
// search has a fixed budget, so two runs give the same version.
import { OPTIMISE_BUDGET } from "../optimizer/budget";
import {
  NO_UNIQUE_BETTER,
  nextUnique,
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
}

/** No second version: the sentence says why. */
export interface UniquesNone {
  none: string;
  seconds: number;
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
  | { kind: "done"; withUniques: WithUniques; snapshot: Snapshot | null };

/** How often a measurement that failed without a stop is asked again. */
const MEASURE_RETRIES = 2;

const message = (e: string): string => e.split("\n")[0] ?? "";

/**
 * Wears unique items on the winner, one after the other: measure, wear the item with the largest damage gain (a `better` row,
 * else an `attributes` row), measure again; at most `UNIQUES_MAX` items. An `attributes` row is kept only when Optimise
 * leaves nothing missing, else the build before it is put back and the item is never tried again. At the end Optimise once and
 * the check of the version. A failure leaves the plain result as it is and says why in `none`.
 */
export async function wearUniques(input: UniquesInput): Promise<UniquesEnd> {
  const { deps, plain, stopped, show } = input;
  const u = deps.uniques;
  const t0 = deps.now();
  const seconds = (): number => Math.round((deps.now() - t0) / 100) / 10;
  const none = (reason: string): UniquesEnd => ({
    kind: "done",
    withUniques: { none: reason, seconds: seconds() },
    snapshot: null,
  });
  const optimiseAndApply = async (): Promise<BestOutcome<BuildNumbers>> => {
    const found = await deps.optimise(OPTIMISE_BUDGET, { rounds: true });
    if (!found.ok) return found;
    if (stopped()) return { ok: false, error: "The run was cancelled." };
    return deps.apply();
  };

  show("Unique items: opening the winner", 0);
  const opened = await u.open(plain.snapshot);
  if (stopped()) return { kind: "stopped" };
  if (!opened.ok) return none(`The unique items could not be tried: ${message(opened.error)}`);

  const usedSlots = new Set<string>();
  const tried = new Set<string>();
  let worn = 0;
  for (let attempt = 0; attempt < UNIQUES_ATTEMPTS && worn < UNIQUES_MAX; attempt++) {
    show("Unique items: measuring", worn, { done: 0, total: 0 });
    // a measurement that ends without anyone stopping it (the job gives way to another one, or the build on screen changed
    // while it ran) is asked again; what it found before is kept, so the second ask is short
    let measured = await u.measure((done, total) => show("Unique items: measuring", worn, { done, total }));
    for (let again = 0; again < MEASURE_RETRIES && !measured.ok && !stopped(); again++)
      measured = await u.measure((done, total) => show("Unique items: measuring", worn, { done, total }));
    if (stopped()) return { kind: "stopped" };
    if (!measured.ok) {
      if (worn === 0) return none(`The unique items could not be measured: ${message(measured.error)}`);
      break;
    }
    const pick = nextUnique(measured.value, usedSlots, tried);
    if (!pick) break;
    show(`Unique items: wearing ${worn + 1} of at most ${UNIQUES_MAX}`, worn);
    const before = await deps.snapshot();
    if (!before) return none("The build could not be read before an item was worn.");
    tried.add(uniqueId(pick.slot, pick.name));
    // an item that does not hold (the fit fails, or Optimise leaves a requirement open) is taken off by putting the build back
    const putBack = async (): Promise<boolean> => {
      const back = await u.open(before.snapshot);
      return back.ok;
    };
    const wornNow = await u.wear(pick.slot, pick.name);
    if (stopped()) return { kind: "stopped" };
    if (!wornNow.ok) {
      if (!(await putBack())) return none("The build could not be put back after an item failed.");
      continue;
    }
    if (pick.verdict === "attributes") {
      show(`Unique items: searching the tree for item ${worn + 1}`, worn);
      const filled = await optimiseAndApply();
      if (stopped()) return { kind: "stopped" };
      if (!filled.ok || u.state().missing > 0) {
        if (!(await putBack())) return none("The build could not be put back after an item failed.");
        continue;
      }
    }
    usedSlots.add(pick.slot);
    worn++;
  }
  if (worn === 0) return none(NO_UNIQUE_BETTER);

  show("Unique items: searching the final tree", worn);
  const final = await optimiseAndApply();
  if (stopped()) return { kind: "stopped" };
  if (!final.ok) return none(`The build with unique items could not be finished: ${message(final.error)}`);
  show("Unique items: checking the version", worn);
  const state = u.state();
  const numbers = final.value;
  const compare = input.minionRatio !== null ? numbers.figure * input.minionRatio : numbers.figure;
  const reason = uniquesInvalid({
    compare,
    ehp: numbers.ehp,
    plainCompare: plain.compare,
    threshold: input.threshold,
    missing: state.missing,
  });
  if (reason !== null) return none(reason);
  const snap = await deps.snapshot();
  if (!snap) return none("The build with unique items could not be read.");
  return {
    kind: "done",
    withUniques: {
      buildName: uniquesBuildName(plain.name),
      items: state.worn.map((i) => ({ slot: i.slot, name: i.name })),
      figure: numbers.figure,
      damageKind: numbers.damageKind,
      ehp: numbers.ehp,
      compare,
      totalDps: numbers.totalDps,
      code: snap.code,
      seconds: seconds(),
    },
    snapshot: snap.snapshot,
  };
}
