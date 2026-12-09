import { damageFigure } from "../engine/figure";
import type { StatKey } from "../engine/protocol";
import type { UniqueFindings } from "../engine/unique-find";
import { shownUniqueRows, uniqueMissing, whereYouAre } from "./blocks";
import {
  gearCheckLines,
  gearCheckSentences,
  gearPriorities,
  gearSlotLines,
  requirementLine,
  runeLine,
  tierMeaning,
} from "./gear";
import type { Guide, GuideSection, OrderNode } from "./guide";

/** Plain JSON, the same shape the tools answer with. */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

/** The numbers a summary names per checkpoint, under the engine's own keys. */
const SUMMARY_STATS: readonly StatKey[] = [
  "TotalDPS",
  "Life",
  "EnergyShield",
  "Spirit",
  "TotalEHP",
  "FireResist",
  "ColdResist",
  "LightningResist",
  "ChaosResist",
];

/** The longest page of the guide's text, in characters. */
export const PAGE_CHARS = 12000;

/** The names of the nodes that are not small, in click order: what the guide's "On the way" lines are built from. */
const bigNames = (nodes: readonly OrderNode[]): string[] =>
  nodes.filter((n) => n.kind !== "small").map((n) => n.name);

function numbersOf(s: GuideSection): { [key: string]: number | null } | null {
  const a = s.answer;
  if (a === null) return null;
  const out: { [key: string]: number | null } = {};
  for (const key of SUMMARY_STATS) {
    if (key === "TotalDPS" && !a.skillUsable) continue;
    const v = a.stats[key];
    if (key === "EnergyShield" && !(v !== null && v > 0)) continue;
    // whole numbers: the summary is read, not calculated with; the full figures are in `checkpoint: n`
    out[key] = v === null ? null : Math.round(v);
    if (key === "TotalDPS") {
      // the one damage figure under one name; the raw numbers stay beside it
      const figure = damageFigure(a.stats).value;
      out.damage = figure === null ? null : Math.round(figure);
      const combined = a.stats.CombinedDPS;
      if (combined !== undefined) out.CombinedDPS = combined === null ? null : Math.round(combined);
    }
  }
  return out;
}

/**
 * One checkpoint in short: level, label, points, the big nodes by name (and the small ascendancy nodes), Support Gems, helper
 * skills, the numbers.
 */
function checkpointSummary(sections: readonly GuideSection[], index: number): Json {
  const s = sections[index] as GuideSection;
  // The Support Gems are named in full at the first checkpoint with numbers and after that only where they change.
  const a = s.answer;
  const first = !sections.slice(0, index).some((x) => x.answer !== null);
  return {
    checkpoint: index + 1,
    level: s.level,
    label: s.label,
    points: { passive: s.points.passive, ascendancy: s.points.ascendancy },
    ...((s.spent.passive < s.points.passive || s.spent.ascendancy < s.points.ascendancy) && {
      spent: { passive: s.spent.passive, ascendancy: s.spent.ascendancy },
    }),
    ...(s.standIn && { standInSkill: s.standIn.name }),
    ...(s.mainFromHere && { mainSkillFromHere: true }),
    nodes: bigNames(s.passiveNodes),
    ascendancyNodes: bigNames(s.ascendancyNodes),
    smallPassives: s.passiveNodes.filter((n) => n.kind === "small").length,
    // the ascendancy's small nodes by name: few, and a step may spend its new points on them alone (the way to a later notable)
    ...(s.ascendancyNodes.some((n) => n.kind === "small") && {
      smallAscendancy: s.ascendancyNodes.filter((n) => n.kind === "small").map((n) => n.name),
    }),
    ...(a && {
      gemLevel: a.gemLevel,
      ...(first && { supportGems: a.supports.map((g) => g.name) }),
      ...(!first && a.supportsAdded.length > 0 && { supportGemsNew: a.supportsAdded.map((g) => g.name) }),
      ...(a.supportsRemoved.length > 0 && { supportGemsGone: a.supportsRemoved.map((g) => g.name) }),
      ...(a.helpersNew.length > 0 && { helperSkillsNew: a.helpersNew.map((h) => h.name) }),
      ...(a.helpersGone.length > 0 && { helperSkillsGone: a.helpersGone.map((h) => h.name) }),
      ...(a.trigger !== undefined && { triggerSkill: a.trigger?.name ?? null }),
      ...(a.trigger?.supports !== undefined && { triggerSupportGems: a.trigger.supports.map((g) => g.name) }),
      ...(a.triggerNew && { triggerSkillNew: true }),
      damageKind: a.stats.DamageKind ?? null,
      numbers: numbersOf(s),
    }),
  };
}

/**
 * The guide in short, for a model to tell the player in its own words: the build, per checkpoint what to take and what
 * the numbers are, the helper skills of the last checkpoint with their first appearance, how to play and the assumptions.
 */
export function guideSummary(
  guide: Guide,
  playerLevel?: number | null,
  uniques?: UniqueFindings | null,
): { [key: string]: Json } {
  const h = guide.header;
  const where = whereYouAre(guide, playerLevel);
  const last = [...guide.sections].reverse().find((s) => s.answer !== null)?.answer ?? null;
  return {
    ...(h.dataNote && { dataNote: h.dataNote }),
    build: {
      class: h.className,
      ascendancy: h.ascendancyName === "" ? null : h.ascendancyName,
      skill: h.skill?.name ?? null,
      level: h.level,
      gearTier: h.gearTier,
    },
    // the step the player is in and what the character should have by now (the facts of the block "Where you are")
    ...(where && { youAreHere: JSON.parse(JSON.stringify(where)) as Json }),
    damageKind: last?.stats.DamageKind ?? null,
    ...(last?.stats.DamageKind === "per minion" &&
      typeof last.stats.MinionLimit === "number" && { minionLimit: last.stats.MinionLimit }),
    ...(guide.skillsWhileLeveling &&
      guide.skillsWhileLeveling.length > 0 && {
        skillsWhileLeveling: guide.skillsWhileLeveling.map((x) => ({
          from: x.from,
          to: x.to,
          skill: x.name,
          ...(x.supports && { supportGems: x.supports.map((g) => g.name) }),
        })),
      }),
    ...(guide.needs && {
      mainSkillNeeds: {
        verb: guide.needs.verb,
        types: guide.needs.types,
        statement: guide.needs.statement,
        chosen: "the usable skill with all these types and the highest damage of its own",
      },
    }),
    supportGemsAtEnd: last?.supports.map((g) => g.name) ?? [],
    checkpoints: guide.sections.map((_, i) => checkpointSummary(guide.sections, i)),
    ...(guide.gear && {
      gear: {
        tier: guide.gear.tier,
        priorities: gearPriorities(guide.gear),
        resistances: [...gearCheckLines(guide.gear), ...gearCheckSentences(guide.gear)],
        meaning: tierMeaning(guide.gear.facts, guide.gear.tier),
        slots: guide.gear.pieces.map((p) => ({
          slot: p.slot,
          base: p.base,
          ...(requirementLine(p.requires) !== "" && { requires: requirementLine(p.requires) }),
          ...(runeLine(p) !== "" && { sockets: runeLine(p) }),
          ...gearSlotLines(p),
          // the same stats with their figures apart, so that a model need not read them out of the text
          stats: p.mods.map((m) => ({
            text: m.text,
            kind: m.kind,
            tier: m.tier ?? null,
            tiers: m.tiers ?? null,
            itemLevel: m.itemLevel ?? null,
          })),
        })),
      },
    }),
    ...(guide.howToPlay !== null && {
      howToPlay: guide.howToPlay.map((step) => ({
        skill: step.name,
        role: step.role,
        ...(step.spirit > 0 && { spirit: step.spirit }),
        sentence: step.sentence,
      })),
    }),
    ...(uniques !== undefined && { uniques: uniquesSummary(uniques) }),
    assumptions: guide.assumptions,
  };
}

/** A change as a percent with one decimal, or null where the engine has none. */
const percentOf = (ratio: number | null): number | null =>
  ratio === null ? null : Math.round(ratio * 1000) / 10;

/** The unique items of the block, in short; `null` findings say that nothing was measured for this build. */
function uniquesSummary(findings: UniqueFindings | null): Json {
  if (findings === null) return { status: "not measured", next: "call get_uniques" };
  return {
    status: "measured",
    candidates: findings.candidates,
    measured: findings.measured,
    shown: shownUniqueRows(findings).map((r) => ({
      slot: r.slot,
      name: r.name,
      verdict: r.verdict,
      damagePercent: percentOf(r.damageChange),
      survivalPercent: percentOf(r.survivalChange),
      ...(r.verdict === "attributes" && { needs: uniqueMissing(r) }),
    })),
  };
}

/** One checkpoint of the guide in full: the section as the guide holds it (nodes, Support Gems, numbers, gear, quest rewards). */
export function checkpointData(guide: Guide, n: number): Json {
  const s = guide.sections[n - 1];
  if (!s) return null;
  return JSON.parse(JSON.stringify({ checkpoint: n, of: guide.sections.length, ...s })) as Json;
}

/**
 * The guide's Markdown in pages of at most `PAGE_CHARS` characters, cut before a heading of the second level (a checkpoint
 * starts one); a part that is longer than a page alone is cut at a line. The pages joined give the text again.
 */
export function guidePages(text: string): string[] {
  const parts = text.split(/(?=^## )/m);
  const pages: string[] = [];
  let page = "";
  const flush = () => {
    if (page !== "") pages.push(page);
    page = "";
  };
  for (const part of parts) {
    if (page.length + part.length <= PAGE_CHARS) {
      page += part;
      continue;
    }
    flush();
    if (part.length <= PAGE_CHARS) {
      page = part;
      continue;
    }
    for (const line of part.split(/(?<=\n)/)) {
      if (page.length + line.length > PAGE_CHARS) flush();
      for (let at = 0; at < line.length; at += PAGE_CHARS) {
        if (page.length + Math.min(PAGE_CHARS, line.length - at) > PAGE_CHARS) flush();
        page += line.slice(at, at + PAGE_CHARS);
      }
    }
  }
  flush();
  return pages.length > 0 ? pages : [""];
}
