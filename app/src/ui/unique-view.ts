import type { WearSlot, WornUnique } from "../engine/protocol";
import type { UniqueFindings, UniqueRow, UniqueVerdict } from "../engine/unique-find";
import type { UniqueState } from "../engine/unique-session";

/** One sentence of what the section does, shown before the first run. */
export const UNIQUE_INTRO =
  "Measures the unique items Path of Building knows on this build: each one is worn in turn and the whole build is calculated again. Nothing changes until you tap Wear it.";

/** Shown instead of the list when the build changed after it was made. */
export const UNIQUE_STALE_TEXT =
  "The build changed since the unique items were measured, so the list no longer fits.";

/** Shown when the run ended because the build changed while it ran. */
export const UNIQUE_SUPERSEDED_TEXT = "The build changed while the unique items were measured.";

/** Shown when the run found no unique item better than the assumed gear. */
export const UNIQUE_NONE_TEXT = "No unique item beats the assumed gear for this build.";

const ATTRIBUTE_NAME = { str: "Strength", dex: "Dexterity", int: "Intelligence" } as const;

/** What the section's groups are called, in the order they are shown. */
const GROUPS: ReadonlyArray<{ verdict: Exclude<UniqueVerdict, "no">; title: string }> = [
  { verdict: "better", title: "Better than the assumed piece" },
  { verdict: "trade", title: "More damage, less survival" },
  { verdict: "attributes", title: "Would help, but your build lacks the attributes" },
];

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** A change as a ratio minus one: "+12.3 %", "-4.0 %", and "about the same" within half a percent either way. */
export function percentText(change: number | null): string {
  if (change === null || !Number.isFinite(change)) return "not calculated";
  const percent = change * 100;
  if (Math.abs(percent) < 0.5) return "about the same";
  return `${percent < 0 ? "-" : "+"}${Math.abs(percent).toFixed(1)} %`;
}

/** The second sentence of the note of an `attributes` row: what Optimise does about it (measured live: it re-chooses attribute nodes the build holds). */
const WEAR_THEN_OPTIMISE =
  " Wear it, then tap Optimise: it can switch attribute nodes you already have to what is missing.";

/** "needs 29 more Strength" / "needs 29 more Strength and 12 more Dexterity"; empty when nothing is missing. */
export function attributeSentence(
  unmet: ReadonlyArray<{ attribute: "str" | "dex" | "int"; required: number; have: number }>,
): string {
  const parts = unmet
    .filter((u) => u.required > u.have)
    .map((u) => `${Math.ceil(u.required - u.have)} more ${ATTRIBUTE_NAME[u.attribute]}`);
  if (parts.length === 0) return "";
  const last = parts.pop() as string;
  return `needs ${parts.length === 0 ? last : `${parts.join(", ")} and ${last}`}`;
}

/** "N effects are not in the numbers"; empty for none. */
export function notCalculatedSummary(lines: readonly string[]): string {
  if (lines.length === 0) return "";
  return `${plural(lines.length, "effect is", "effects are")} not in the numbers`;
}

/** The item's name and its base, apart: the engine spells an item "Name, Base"; the whole spelling is what wearing needs. */
export function splitName(spelled: string): { name: string; base: string } {
  const at = spelled.indexOf(",");
  if (at < 0) return { name: spelled, base: "" };
  return { name: spelled.slice(0, at).trim(), base: spelled.slice(at + 1).trim() };
}

export interface UniqueRowView {
  /** Stable key of the row. */
  key: string;
  slot: WearSlot;
  /** The item as the engine spells it: what `session.setUnique` takes. */
  wearName: string;
  name: string;
  base: string;
  /** "from level 45". */
  level: string;
  /** "Damage +12.3 %". */
  damage: string;
  /** "Survival -4.0 %". */
  survival: string;
  /** "2 effects are not in the numbers" with the lines; null when all are calculated. */
  notCalculated: { summary: string; lines: string[] } | null;
  /** "Grants the skill X"; null when it grants none. */
  grants: string | null;
  /** "Your character cannot wear it yet: needs 29 more Strength."; null when the build has the attributes. */
  lacks: string | null;
  /** The engine's sentence when the fit failed. */
  error: string | null;
}

export interface UniqueGroupView {
  verdict: Exclude<UniqueVerdict, "no">;
  title: string;
  rows: UniqueRowView[];
}

export type UniquesView =
  | { kind: "idle"; text: string; button: string }
  | { kind: "running"; text: string; fraction: number | null }
  | { kind: "stale"; text: string; button: string }
  | { kind: "failed"; text: string; button: string }
  | {
      kind: "ready";
      groups: UniqueGroupView[];
      /** The sentence when no group has a row; null otherwise. */
      none: string | null;
      /** "12 items calculated in full, 299 looked at; 7 did not help". */
      summary: string;
    };

/** One row of the findings as the screen shows it. */
export function rowView(row: UniqueRow): UniqueRowView {
  const { name, base } = splitName(row.name);
  const lack = attributeSentence(row.unmetAttributes);
  return {
    key: `${row.slot}|${row.name}`,
    slot: row.slot,
    wearName: row.name,
    name,
    base,
    level: `from level ${row.levelRequirement}`,
    damage: `Damage ${percentText(row.damageChange)}`,
    survival: `Survival ${percentText(row.survivalChange)}`,
    notCalculated:
      row.notCalculated.length === 0
        ? null
        : { summary: notCalculatedSummary(row.notCalculated), lines: [...row.notCalculated] },
    grants: row.grantsSkill === null ? null : `Grants the skill ${row.grantsSkill}`,
    lacks: lack === "" ? null : `Your character cannot wear it yet: ${lack}.${WEAR_THEN_OPTIMISE}`,
    error: row.error ?? null,
  };
}

/** The findings as groups (only those with rows) and the one line under them. */
export function findingsView(findings: UniqueFindings): Extract<UniquesView, { kind: "ready" }> {
  const groups = GROUPS.map((g) => ({
    verdict: g.verdict,
    title: g.title,
    rows: findings.rows.filter((r) => r.verdict === g.verdict).map(rowView),
  })).filter((g) => g.rows.length > 0);
  const didNotHelp = findings.rows.filter((r) => r.verdict === "no" && r.error === undefined).length;
  const failed = findings.rows.filter((r) => r.error !== undefined).length;
  const summary = `${plural(findings.measured, "item", "items")} calculated in full, ${findings.candidates} looked at${didNotHelp > 0 ? `; ${didNotHelp} did not help` : ""}${failed > 0 ? `; ${failed} could not be calculated` : ""}`;
  return { kind: "ready", groups, none: groups.length === 0 ? UNIQUE_NONE_TEXT : null, summary };
}

/** What the section shows for the state of the job; `stale`: findings are ready but the build is another one now. */
export function uniquesViewOf(state: UniqueState, stale: boolean): UniquesView {
  switch (state.kind) {
    case "idle":
      return { kind: "idle", text: UNIQUE_INTRO, button: "Find unique items" };
    case "running":
      return {
        kind: "running",
        text: uniqueRunText(state),
        fraction: uniqueRunFraction(state),
      };
    case "failed":
      return { kind: "failed", text: state.message, button: "Measure again" };
    case "superseded":
      return { kind: "failed", text: UNIQUE_SUPERSEDED_TEXT, button: "Measure again" };
    case "ready":
      return stale
        ? { kind: "stale", text: UNIQUE_STALE_TEXT, button: "Measure again" }
        : findingsView(state.findings);
  }
}

type Running = Extract<UniqueState, { kind: "running" }>;

/** The text of a running job; no time estimate. */
export function uniqueRunText(state: Running): string {
  if (state.phase === "measuring")
    return state.total > 0
      ? `Measuring ${state.done} of ${state.total} unique items`
      : "Measuring unique items";
  return `Calculating the build with each of the best ${state.total}: ${state.done} done`;
}

/** How far the job is (0 to 1): the first stage is a quarter of the bar; null before a count is known. */
export function uniqueRunFraction(state: Running): number | null {
  if (state.total <= 0) return null;
  const share = Math.min(1, state.done / state.total);
  return state.phase === "measuring" ? share * 0.25 : 0.25 + share * 0.75;
}

/** The sentence of what runs, for a start that was answered "busy". */
export function uniqueBusySentence(running: {
  optimise: boolean;
  guide: boolean;
  rank: boolean;
  best: boolean;
  fit: boolean;
}): string {
  if (running.fit) return "Gear and gems are being chosen. Try again in a moment.";
  if (running.optimise) return "Optimise is running. Find unique items when it has finished.";
  if (running.guide) return "The leveling guide is being made. Find unique items when it has finished.";
  if (running.rank)
    return "Skills are being ranked for an assistant. Find unique items when that has finished.";
  if (running.best) return "The best-build rule is running. Find unique items when it has finished.";
  return "Another calculation is running. Try again when it has finished.";
}

/** A unique item the build wears, for its place in the piece list. */
export interface WornUniqueView {
  slot: WearSlot;
  name: string;
  base: string;
  /** "Unique item". */
  label: string;
  /** "Worn from level 45"; below the character's level the piece stays the planner's own: see `pending`. */
  level: string;
  notCalculated: { summary: string; lines: string[] } | null;
  grants: string | null;
  /** "Your character cannot wear it yet: needs 29 more Strength."; null when the attributes are there. */
  lacks: string | null;
  /** True when the character is below the level: the place still holds the planner's own piece. */
  pending: boolean;
}

/** What the piece list says of a worn unique item. */
export function wornView(worn: WornUnique): WornUniqueView {
  const { name, base } = splitName(worn.name);
  const lack = attributeSentence(worn.unmetAttributes);
  return {
    slot: worn.slot,
    name,
    base: worn.base !== "" ? worn.base : base,
    label: "Unique item",
    level: worn.worn
      ? `Can be worn from level ${worn.levelRequirement}`
      : `Worn from level ${worn.levelRequirement}; until then this place keeps the assumed piece`,
    notCalculated:
      worn.notCalculated.length === 0
        ? null
        : { summary: notCalculatedSummary(worn.notCalculated), lines: [...worn.notCalculated] },
    grants: worn.grantsSkill === null ? null : `Grants the skill ${worn.grantsSkill}`,
    lacks: lack === "" ? null : `Your character cannot wear it yet: ${lack}.`,
    pending: !worn.worn,
  };
}
