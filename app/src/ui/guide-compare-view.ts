import { damageFigure, OVER_TIME_WORDS } from "../engine/figure";
import type { GuideTrees } from "../engine/guide-code";
import type { BuildInfo, DamageKind, SkillGroup, Stats } from "../engine/protocol";
import type { BuildState } from "../tree/build";
import type { TreeGraph } from "../tree/model";
import { GEAR_TIER_CHOICES } from "./gear-tiers";
import { skillGroupName } from "./skill-name";
import { formatNumber } from "./stat-pairs";

/** One build as the table shows it. */
export interface CompareSide {
  className: string;
  /** Empty without an ascendancy. */
  ascendancyName: string;
  level: number;
  /** The name of the main skill; null when the build has none. */
  mainSkill: string | null;
  stats: Stats;
}

export interface CompareRow {
  key: string;
  label: string;
  mine: string;
  guide: string;
}

export interface CompareView {
  rows: CompareRow[];
  /** The sentence about what the two builds do not share, or null when they are alike in all of it. */
  notLikeForLike: string | null;
  footer: string;
}

export interface CompareInput {
  mine: CompareSide;
  guide: CompareSide;
  /** The label of the assumed gear's tier when the build on screen wears assumed gear, else null. */
  assumed: { tierLabel: string } | null;
  /** What the guide's code holds besides the build; null when not known. */
  trees: GuideTrees | null;
}

/** What the two columns' settings mean for the numbers (the tool answers it alone). */
export const COMPARE_SETTINGS =
  "Each build is calculated with its own Path of Building 2 settings, such as charges and what the enemy is assumed to be. The guide's author chose the guide's settings, so its numbers can be higher than what you would see in play.";

export const COMPARE_FOOTER = `${COMPARE_SETTINGS} Nothing of the guide is kept: close this and it is gone.`;

/** The longest skill name of a guide the table shows, in characters. */
export const SKILL_NAME_MAX = 80;

/** The name of the active skill of the guide's main group; never the author's label of the group. */
export function guideSkillName(groups: readonly SkillGroup[], main: number): string | null {
  const g = groups.find((x) => x.index === main) ?? null;
  if (!g) return null;
  // A group with a meta gem holds several active skills and the figure belongs to one of them: name them all.
  const name = g.skills.length === 1 ? (g.skills[0] ?? "") : g.skills.join(", ");
  if (name === "") return null;
  return name.length > SKILL_NAME_MAX ? `${name.slice(0, SKILL_NAME_MAX - 1)}…` : name;
}

/** The guide's build as a side of the table. */
export function guideSide(build: BuildInfo): CompareSide {
  return {
    className: build.className,
    ascendancyName: build.ascendancyName,
    level: build.level,
    mainSkill: guideSkillName(build.skillGroups, build.mainSkillGroup),
    stats: build.stats,
  };
}

/** The build on screen as a side: class, ascendancy and level of the tree, its main skill and the numbers of the header. */
export function screenSide(
  graph: TreeGraph,
  state: BuildState,
  groups: readonly SkillGroup[],
  main: number,
  stats: Stats,
): CompareSide {
  const group = groups.find((x) => x.index === main);
  return {
    className: graph.classes[state.classIndex]?.name ?? "",
    ascendancyName: graph.ascendancies[state.ascendancyIndex]?.name ?? "",
    level: state.level,
    mainSkill: group ? skillGroupName(group) : null,
    stats,
  };
}

/** The input of the table from the engine's answer and the build on screen; the dialog and the tool both use it. */
export function compareInputOf(
  answer: { build: BuildInfo; trees: GuideTrees | null },
  stats: Stats,
  state: BuildState,
  graph: TreeGraph,
  groups: readonly SkillGroup[],
  main: number,
  gear: { tier: string } | null,
): CompareInput {
  return {
    mine: screenSide(graph, state, groups, main, stats),
    guide: guideSide(answer.build),
    assumed: gear
      ? { tierLabel: GEAR_TIER_CHOICES.find((c) => c.tier === gear.tier)?.label ?? gear.tier }
      : null,
    trees: answer.trees,
  };
}

const kindOf = (stats: Stats): DamageKind | null => stats.DamageKind ?? null;

/** The damage figure with its kind: "12,345 (hit)", "4,100 (per minion, up to 6)". */
export function damageCell(stats: Stats, guide: boolean): string {
  const figure = damageFigure(stats);
  if (figure.value === null) return "-";
  if (guide && figure.value <= 0) return "0 (the skill the guide's code has selected deals no damage)";
  const kind = kindOf(stats);
  const words: string[] = [];
  if (kind === "per minion") {
    const limit = stats.MinionLimit;
    words.push(
      typeof limit === "number" && Number.isFinite(limit) && limit > 0
        ? `per minion, up to ${formatNumber(limit)}`
        : "per minion",
    );
  } else if (kind !== null) words.push(kind);
  if (figure.overTime && kind !== "damage over time") words.push(OVER_TIME_WORDS);
  const number = formatNumber(figure.value);
  return words.length === 0 ? number : `${number} (${words.join(", ")})`;
}

const numberCell = (value: number | null | undefined): string => formatNumber(value);
const percentCell = (value: number | null | undefined): string =>
  value === null || value === undefined || !Number.isFinite(value) ? "-" : `${formatNumber(value)}%`;

/** The parts of the "Not like for like" sentence, each only where it applies. */
function differences(input: CompareInput): string[] {
  const { mine, guide, assumed, trees } = input;
  const parts: string[] = [];
  if (assumed)
    parts.push(
      `your build wears assumed gear of the ${assumed.tierLabel} tier, the guide's build wears its own items`,
    );
  if (mine.level !== guide.level)
    parts.push(`the guide's build is level ${guide.level}, yours is level ${mine.level}`);
  const a = kindOf(mine.stats);
  const b = kindOf(guide.stats);
  if (a !== null && b !== null && a !== b)
    parts.push(`the two damage figures are of different kinds (${a} and ${b})`);
  if (trees && trees.count > 1)
    parts.push(
      `the guide's code holds ${trees.count} passive trees and the planner calculated the one it has selected${trees.selectedTitle !== null ? ` ("${trees.selectedTitle}")` : ""}`,
    );
  return parts;
}

/** What the dialog shows for the two builds: the rows of the table, the honest sentence and the footer. */
export function compareView(input: CompareInput): CompareView {
  const { mine, guide } = input;
  const both = (label: string, key: string, f: (s: Stats) => string): CompareRow => ({
    key,
    label,
    mine: f(mine.stats),
    guide: f(guide.stats),
  });
  const rows: CompareRow[] = [
    { key: "class", label: "Class", mine: mine.className || "-", guide: guide.className || "-" },
    {
      key: "ascendancy",
      label: "Ascendancy",
      mine: mine.ascendancyName || "None",
      guide: guide.ascendancyName || "None",
    },
    { key: "skill", label: "Main skill", mine: mine.mainSkill ?? "-", guide: guide.mainSkill ?? "-" },
    { key: "level", label: "Level", mine: String(mine.level), guide: String(guide.level) },
    {
      key: "damage",
      label: "Damage",
      mine: damageCell(mine.stats, false),
      guide: damageCell(guide.stats, true),
    },
    both("Effective hit points", "ehp", (s) => numberCell(s.TotalEHP)),
    both("Life", "life", (s) => numberCell(s.Life)),
    both("Energy Shield", "es", (s) => numberCell(s.EnergyShield)),
    both("Fire resistance", "fire", (s) => percentCell(s.FireResist)),
    both("Cold resistance", "cold", (s) => percentCell(s.ColdResist)),
    both("Lightning resistance", "lightning", (s) => percentCell(s.LightningResist)),
    both("Chaos resistance", "chaos", (s) => percentCell(s.ChaosResist)),
  ];
  const parts = differences(input);
  return {
    rows,
    notLikeForLike:
      parts.length === 0
        ? null
        : `These two builds differ in ways that change the numbers: ${parts.join("; ")}.`,
    footer: COMPARE_FOOTER,
  };
}
