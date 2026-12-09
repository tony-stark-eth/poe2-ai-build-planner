import { shownStat } from "../engine/figure";
import type { StatKey, Stats } from "../engine/protocol";
import type { UniqueFindings, UniqueRow } from "../engine/unique-find";
import { spanStepLabel } from "./checkpoints";
import {
  aboutLoss,
  aboutPercent,
  GEAR_HOW_HEADING,
  type GuideGear,
  gearCheckLines,
  gearCheckSentences,
  gearHow,
  gearIntro,
  gearPriorities,
  gearSlotLines,
  maxHitLine,
  pieceName,
  requirementLine,
  runeLine,
  uniqueSlotLines,
  weakElementSentence,
} from "./gear";
import type {
  FreeAscendancy,
  Guide,
  GuideNeeds,
  GuideQuestReward,
  GuideSection,
  GuideSkillSpan,
  HowToPlayStep,
  OrderNode,
} from "./guide";
import { nodesForPoints, pointsOfNodes } from "./order-points";
import { ROTATION_SENTENCE, triggerChosenSentence, triggerLine, triggerNoneSentence } from "./roles";

/** One block of the guide: what `guideText` and `guidePdf` both lay out. All wording, number formats and orders live here. */
export type GuideBlock =
  | { kind: "title" | "h2" | "h3" | "paragraph"; text: string }
  | { kind: "item"; text: string; marker: string; depth: 0 | 1 }
  | GroupBlock;

/** A block as text and PDF print it: everything but the socket group. */
export type PrintBlock = Exclude<GuideBlock, { kind: "group" }>;

/** A Support Gem in a socket group; `isNew` is set for a gem that joined at this step. */
export interface GroupGem {
  name: string;
  tier: number;
  isNew: boolean;
  /** Finished text for a new gem that carries a measured number ("about 18 % more damage"); absent otherwise. */
  note?: string;
}

/**
 * A socket group: a skill with its Support Gems, as the player sockets them in the game. `text` is the skill's name;
 * `role` says what the skill is for ("main skill", "trigger skill", "helper skill: buff, Spirit 100"). `supports` is
 * absent for a skill the guide chooses no Support Gems for (a helper skill), and empty where none is usable yet.
 * The dialog shows a card for it; text and PDF show the short list of `groupItems`.
 */
export interface GroupBlock {
  kind: "group";
  text: string;
  role: string;
  /** The skill joined at this step (a trigger or helper skill that was not there before). */
  isNew: boolean;
  supports?: GroupGem[];
}

/** The sentence under the assumptions when a gem of the guide carries a number. */
export const SUPPORT_ADDS_SENTENCE =
  "A percentage next to a new Support Gem is what it adds with the step's other gems in place, measured before helper skills; it explains the choice and does not add up to the step's numbers.";

/** What a new Support Gem adds, as the words after its name: "about 18 % more damage", "under 1 % more damage" or "almost nothing now". */
export function supportAddsNote(adds: number): string {
  const loss = aboutLoss(adds);
  if (loss !== undefined) return `${loss} with it now`;
  const percent = aboutPercent(adds);
  return percent === undefined ? "almost nothing now" : `${percent} more damage`;
}

/** The word shown for a gem that joined at this step. */
export const NEW_MARK = "new";

/** What a group shows when it has no Support Gem yet. */
export const NO_SUPPORTS_TEXT = "No Support Gem yet";

/** The short list text and the PDF print for a socket group: the skill, then its Support Gems one level down. */
export function groupItems(g: GroupBlock): PrintBlock[] {
  const out: PrintBlock[] = [
    { kind: "item", text: `${g.text} (${g.role})${g.isNew ? `, ${NEW_MARK}` : ""}`, marker: "-", depth: 0 },
  ];
  if (g.supports === undefined) return out;
  if (g.supports.length === 0) out.push({ kind: "item", text: NO_SUPPORTS_TEXT, marker: "-", depth: 1 });
  for (const gem of g.supports)
    out.push({
      kind: "item",
      text: `${gem.name} (tier ${gem.tier})${gem.isNew ? `, ${NEW_MARK}` : ""}${gem.note === undefined ? "" : `, ${gem.note}`}`,
      marker: "-",
      depth: 1,
    });
  return out;
}

/** The blocks as text and PDF print them: every socket group becomes its short list. */
export const printBlocks = (blocks: readonly GuideBlock[]): PrintBlock[] =>
  blocks.flatMap((b) => (b.kind === "group" ? groupItems(b) : [b]));

/** A number in a fixed form: comma for thousands, at most one decimal with a point; a dash where there is none. */
export function formatGuideNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  const tenths = Math.round(Math.abs(value) * 10);
  const whole = String(Math.floor(tenths / 10)).replace(/\B(?=(\d{3})+$)/g, ",");
  const decimal = tenths % 10;
  return `${value < 0 && tenths > 0 ? "-" : ""}${whole}${decimal > 0 ? `.${decimal}` : ""}`;
}

/** A figure of the numbers block as the stats bar shows it: whole, comma for thousands; a dash where there is none. */
export function formatWholeNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  const whole = Math.round(Math.abs(value));
  return `${value < 0 && whole > 0 ? "-" : ""}${String(whole).replace(/\B(?=(\d{3})+$)/g, ",")}`;
}

/** The label of a row: the damage figure of a minion skill is one minion's, and the label says so (as the stats bar does). */
function rowLabel(row: { key: StatKey; label: string }, stats: Stats): string {
  return row.key === "TotalDPS" && stats.DamageKind === "per minion" ? `${row.label} per minion` : row.label;
}

/** The numbers in the order of the app's numbers strip (a copy of its list, so that this file stays free of the interface). */
const ROWS: ReadonlyArray<{ key: StatKey; label: string; unit?: string; onlyAboveZero?: boolean }> = [
  { key: "TotalDPS", label: "DPS" },
  { key: "Life", label: "Life" },
  { key: "Mana", label: "Mana" },
  { key: "EnergyShield", label: "Energy Shield", onlyAboveZero: true },
  { key: "Ward", label: "Runic Ward", onlyAboveZero: true },
  { key: "Spirit", label: "Spirit" },
  { key: "TotalEHP", label: "EHP" },
  { key: "Armour", label: "Armour" },
  { key: "Evasion", label: "Evasion" },
  { key: "FireResist", label: "Fire", unit: "%" },
  { key: "ColdResist", label: "Cold", unit: "%" },
  { key: "LightningResist", label: "Lightning", unit: "%" },
  { key: "ChaosResist", label: "Chaos", unit: "%" },
];

/** The heading of the technical list at the end; the interface shows it as the collapsed part. */
export const ABOUT_HEADING = "About this guide";

/** The heading of the section about how to use the helper skills; the same words in every layout. */
export const HOW_TO_PLAY_HEADING = "How to play";

/** The heading of the list of assumptions; the interface files that section under "About this guide". */
export const ASSUMPTIONS_HEADING = "Assumptions";

const plural = (n: number, one: string, many: string) => `${formatGuideNumber(n)} ${n === 1 ? one : many}`;

const capital = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

const title = (text: string): GuideBlock => ({ kind: "title", text });
const h2 = (text: string): GuideBlock => ({ kind: "h2", text });
const h3 = (text: string): GuideBlock => ({ kind: "h3", text });
const paragraph = (text: string): GuideBlock => ({ kind: "paragraph", text });
const bullets = (texts: string[]): GuideBlock[] =>
  texts.map((text) => ({ kind: "item", text, marker: "-", depth: 0 }));

const ATTRIBUTE_ORDER = ["Strength", "Dexterity", "Intelligence"];

/**
 * The small nodes of one list item: runs of nodes with the same name as "Spell Damage (3 nodes)", then the attribute nodes as
 * one statement per attribute, "Intelligence ×12", in the order Strength, Dexterity, Intelligence.
 */
function smallNodeTexts(nodes: readonly OrderNode[]): string[] {
  const runs: { text: string; count: number }[] = [];
  const attributes = new Map<string, number>();
  for (const n of nodes) {
    if (n.attribute !== undefined) {
      const name = capital(n.attribute as string);
      attributes.set(name, (attributes.get(name) ?? 0) + 1);
      continue;
    }
    const last = runs[runs.length - 1];
    if (last && last.text === n.name) last.count += 1;
    else runs.push({ text: n.name, count: 1 });
  }
  const out = runs.map((r) => (r.count === 1 ? r.text : `${r.text} (${r.count} nodes)`));
  const known = ATTRIBUTE_ORDER.filter((a) => attributes.has(a));
  const other = [...attributes.keys()].filter((a) => !ATTRIBUTE_ORDER.includes(a)).sort();
  for (const name of [...known, ...other]) out.push(`${name} ×${attributes.get(name)}`);
  return out;
}

/**
 * The order told through the notable nodes: one numbered item per node that is not small, with the small nodes taken since
 * the previous item after it ("On the way: ..."); small nodes after the last big one end as "Then: ...". A list without a
 * big node is one plain "Take: ...". When a later step holds a big node (`towards`), the small nodes at the end lead to it and
 * the item says so: "Towards X (you reach it in a later step): ...". No ids.
 */
const nodeList = (nodes: OrderNode[], towards: string | null = null): GuideBlock[] => {
  const texts: string[] = [];
  let small: OrderNode[] = [];
  let notables = 0;
  for (const n of nodes) {
    if (n.kind === "small") {
      small.push(n);
      continue;
    }
    notables += 1;
    texts.push(small.length > 0 ? `${n.name}. On the way: ${smallNodeTexts(small).join(", ")}` : n.name);
    small = [];
  }
  if (small.length > 0)
    texts.push(
      `${towards !== null ? `Towards ${towards} (you reach it in a later step)` : notables === 0 ? "Take" : "Then"}: ${smallNodeTexts(small).join(", ")}`,
    );
  return texts.map((text, i) => ({ kind: "item", text, marker: `${i + 1}.`, depth: 0 }));
};

/** "18 passive" when the build spends what the level gives, "17 of 18 passive" when it spends less. */
const pointsPart = (spent: number, given: number, word: string) =>
  `${spent < given ? `${formatGuideNumber(spent)} of ` : ""}${formatGuideNumber(given)} ${word}`;

/** The lines of one quest option or reward as one text: the first line, the rest as "(also: a, b)". No line break or tab remains. */
function oneLine(text: string): string {
  const [first = "", ...rest] = text
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter((l) => l !== "");
  return rest.length > 0 ? `${first} (also: ${rest.join(", ")})` : first;
}

/**
 * A quest reward as "Act 1, Clearfell (area level 2), Beira: +10% to Cold Resistance"; a choice as "...: choose one" with one
 * sub-item per option, or "...: take X (more damage)" with one sub-item "the other options: ..." once an option is taken. The place and the giver are PoB2's `Area` and `Info`, left out when the rules have none.
 */
function questBlocks(q: GuideQuestReward): GuideBlock[] {
  const place = q.area === null ? `area level ${q.areaLevel}` : `${q.area} (area level ${q.areaLevel})`;
  let head = `Act ${q.act}, ${place}`;
  const giver = q.info ?? q.description;
  if (giver !== null && giver !== "") head += `, ${giver}`;
  const taken = q.choice?.option ? oneLine(q.choice.option) : null;
  const parts: string[] = [];
  if (q.reward !== null) parts.push(oneLine(q.reward));
  if (q.options.length > 0) {
    const reason = q.choice?.why === "survival" ? "more survival" : "more damage";
    parts.push(
      taken === null
        ? q.choice?.open
          ? "choose one (none of them changes this build's damage or survival)"
          : "choose one"
        : `take ${taken} (${reason})`,
    );
  }
  head += parts.length > 0 ? `: ${parts.join(", and ")}` : "";
  if (q.weaponSetPoints > 0) head += ` (${plural(q.weaponSetPoints, "passive point", "passive points")})`;
  const out: GuideBlock[] = [{ kind: "item", text: head, marker: "-", depth: 0 }];
  if (taken === null) {
    // a quest that stayed open: one sub-item per option
    for (const option of q.options) out.push({ kind: "item", text: oneLine(option), marker: "-", depth: 1 });
  } else {
    // the taken option is named in the head line; the rest follow in one sub-item
    const others = q.options.map(oneLine).filter((o) => o !== taken);
    if (others.length > 0)
      out.push({ kind: "item", text: `the other options: ${others.join("; ")}`, marker: "-", depth: 1 });
  }
  return out;
}

/** Why the engine left a helper skill out at a step, as the end of a sentence. */
function refusedReason(reason: string, level: number): string {
  if (reason === "level") return `it has no gem level at character level ${level}`;
  if (reason === "attributes") return "the build does not have the attributes it needs";
  if (reason === "spirit") return "there is not enough Spirit for it";
  return `Path of Building does not allow it here (${reason})`;
}

/**
 * The lines about the helper skills of one checkpoint; `first` is true for the first checkpoint with numbers. A helper skill
 * that was in at an earlier step and is not now is not "gone": the engine refused it, and one sentence says why.
 */
function helperBlocks(a: NonNullable<GuideSection["answer"]>, first: boolean, level: number): GuideBlock[] {
  const helpers = a.helpers;
  if (helpers === null) return [];
  const out: GuideBlock[] = [];
  // every step names its helper skills in full, so that a step can be read on its own: one card each
  if (helpers.length === 0) out.push(paragraph("Helper skills: none yet"));
  const added = new Set(a.helpersNew.map((h) => h.id));
  for (const h of helpers)
    out.push({
      kind: "group",
      text: h.name,
      role: `helper skill: ${h.role}${h.spirit > 0 ? `, Spirit ${formatGuideNumber(h.spirit)}` : ""}`,
      isNew: !first && added.has(h.id),
    });
  if (!first) {
    for (const gone of a.helpersGone) {
      const why = a.helpersRefused.find((r) => r.id === gone.id);
      out.push(
        paragraph(`${gone.name} is left out here${why ? `: ${refusedReason(why.reason, level)}` : ""}.`),
      );
    }
  }
  return out;
}

/**
 * The lines about the skill that triggers the main skill at one step (only when the guide's main skill needs one): "Cast X to
 * trigger Y: why", how it was chosen (once per guide, at the first step that names one), or that none is usable yet; and at
 * a step where it changed, "New here: X (trigger skill)".
 */
function triggerBlocks(
  a: NonNullable<GuideSection["answer"]>,
  needs: GuideNeeds | undefined,
  main: string | null,
  saysHow: boolean,
): GuideBlock[] {
  if (needs === undefined || a.trigger === undefined) return [];
  if (a.trigger === null) return [paragraph(triggerNoneSentence(needs.types))];
  const out: GuideBlock[] = [paragraph(triggerLine(needs, a.trigger.name, main ?? needs.skill))];
  out.push({
    kind: "group",
    text: a.trigger.name,
    role: "trigger skill",
    isNew: a.triggerNew === true,
    ...(a.trigger.supports !== undefined && {
      supports: a.trigger.supports.map((g) => ({ name: g.name, tier: g.tier, isNew: false })),
    }),
  });
  if (saysHow)
    out.push(
      paragraph(
        triggerChosenSentence(needs.types, a.trigger.supports !== undefined, needs.supportsLeftOut === true),
      ),
    );
  return out;
}

function stepText(step: HowToPlayStep): string {
  const head = `${step.name} (${step.role}${step.spirit > 0 ? `, Spirit ${formatGuideNumber(step.spirit)}` : ""})`;
  return `${head}: ${step.sentence}${step.description === null ? "" : ` Path of Building says: ${step.description}`}`;
}

/** The heading of the list of skills played while leveling. */
export const SKILLS_WHILE_LEVELING_HEADING = "Skills while leveling";

/** The list near the top: which skill to play at which levels, the main skill last. Nothing when the main skill is used from the start. */
function skillsWhileLevelingBlocks(spans: readonly GuideSkillSpan[] | undefined): GuideBlock[] {
  if (!spans || spans.length < 2) return [];
  const main = spans[spans.length - 1] as GuideSkillSpan;
  return [
    h2(SKILLS_WHILE_LEVELING_HEADING),
    paragraph(
      `${main.name} cannot be used before level ${main.from}. Until then the guide uses skills that are like it, chosen by calculation, and its numbers are for them.`,
    ),
    ...bullets(
      spans.map((x, i) =>
        i === spans.length - 1
          ? `From level ${x.from}: ${x.name} (the main skill)`
          : `${spanStepLabel(x.from, x.to, x.name)}${spanSupportsText(x)}`,
      ),
    ),
    ...(spans.some((x) => x.supports !== undefined) ? [paragraph(SPAN_SUPPORTS_SENTENCE)] : []),
  ];
}

/** What closes the list when it names Support Gems. */
export const SPAN_SUPPORTS_SENTENCE =
  "The Support Gems are chosen by calculation for the last level of each stretch of levels, and a change of skill means new Support Gems.";

/** The Support Gems of a stretch of levels, as the end of its line; nothing when the guide has no answer for it. */
function spanSupportsText(span: GuideSkillSpan): string {
  if (span.supports === undefined) return "";
  return span.supports.length === 0
    ? ". No Support Gem yet."
    : `. Support Gems: ${span.supports.map((g) => g.name).join(", ")}`;
}

/** The skill a step is calculated with: a stand-in's id, or "main" for the guide's own skill. */
const skillOf = (s: GuideSection): string => s.standIn?.id ?? "main";

/**
 * The lines of a step that name its skill. The first step calculated with a skill says from which level that skill is played
 * (the guide's span list, when it has one); every later step in the span names the stand-in it was calculated with.
 */
function skillLineBlocks(
  s: GuideSection,
  main: string | null,
  before: GuideSection | undefined,
  spans: readonly GuideSkillSpan[] | undefined,
): GuideBlock[] {
  const isMain = !s.standIn;
  if (isMain && !s.mainFromHere) return [];
  const first = isMain || before === undefined || skillOf(before) !== skillOf(s);
  const span = first
    ? isMain
      ? spans?.at(-1)
      : spans?.find((x) => x.id === s.standIn?.id && x.from <= s.level && s.level <= x.to)
    : undefined;
  if (span !== undefined)
    return [
      paragraph(
        `You play ${isMain ? (main ?? span.name) : span.name} from level ${span.from}. The Support Gems below are for it and start new; the numbers are for it.`,
      ),
    ];
  if (s.standIn) return [paragraph(`Skill for this step: ${s.standIn.name}. The numbers below are for it.`)];
  return [
    paragraph(
      `From here you play ${main ?? "the main skill"}. The Support Gems start new with it, and the numbers are for it.`,
    ),
  ];
}

/** What the step with the tree at hand needs besides the section: its neighbour, the guide's spans and what only the guide knows. */
interface StepContext {
  before: GuideSection | undefined;
  spans: readonly GuideSkillSpan[] | undefined;
  /** The next node that is not small in a later step, per list; null when there is none. */
  towardsPassive: string | null;
  towardsAscendancy: string | null;
  /** This step opens the guide's node lists: the legend goes before them. */
  legend: boolean;
  /** This step is the first with a quest reward that carries Weapon Set Passive Skill Points. */
  weaponSetNote: boolean;
  /** This step is the first that prints a Gem level: it says what that is. */
  gemLevelNote: boolean;
  /** This step is the first that prints a Support Gem with its tier: it says what a tier is. */
  tierNote: boolean;
  /** The rows of the numbers that some step of the guide prints: every step prints them. */
  rows: ReadonlySet<StatKey>;
  /** What this step says about where its ascendancy points come from; empty where they do not rise. */
  ascendancyLines: string[];
  /** The part "Free ascendancy points": only the last step has it. */
  free: FreeAscendancy | null;
}

/** The heading of the part about ascendancy points the build leaves unspent. */
export const FREE_ASCENDANCY_HEADING = "Free ascendancy points";

/** The heading of the block at the top. */
export const AT_A_GLANCE_HEADING = "At a glance";

/**
 * What a step says about its ascendancy points when they are more than at the step before. The first points come from the
 * first trial: the campaign facts' own sentences, then the choice of the guide's ascendancy. Later points are assumed at the
 * level: the step says so in plain words, right under its points (the planner's own sentence, with its reason, stays under
 * "Assumptions"). Nothing where the build has no ascendancy or the facts hold nothing.
 */
function ascendancyLinesOf(guide: Guide, i: number): string[] {
  const s = guide.sections[i] as GuideSection;
  const before = guide.sections[i - 1]?.points.ascendancy ?? 0;
  if (guide.header.ascendancyName === "" || s.points.ascendancy <= before) return [];
  if (before > 0) {
    if (!s.ascendancyAssumed?.length) return [];
    const now = s.points.ascendancy;
    const one = now === before + 1;
    const which = one ? `point ${now}` : `points ${before + 1} ${now === before + 2 ? "and" : "to"} ${now}`;
    const them = one ? "it" : "them";
    return [
      `Ascendancy ${which}: when you get ${them} is this guide's assumption, not confirmed for this game version. The guide counts ${them} from this step on; spend ${them} as soon as you have ${them}.`,
    ];
  }
  const facts = guide.ascendancyFacts;
  if (facts === undefined) return [];
  return [
    [facts.first, facts.entrance, `Choose ${guide.header.ascendancyName} there.`]
      .filter((x): x is string => x !== null)
      .join(" "),
  ];
}

/**
 * A stat line of the tree as a player reads it: the tree marks keywords as "[Tailwind]" or "[Charges|Frenzy Charges]" (the
 * words after the bar are shown) and names as "<underline>{Name}"; line breaks become spaces.
 */
export function treeText(line: string): string {
  return line
    .replace(/<[A-Za-z]+>\{([^}]*)\}/g, "$1")
    .replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, "$1")
    .replace(/\s*\n\s*/g, " ")
    .trim();
}

/** The part about free ascendancy points: how many, why the search left them, and the bigger nodes left to choose from. */
function freeAscendancyBlocks(f: FreeAscendancy): GuideBlock[] {
  const out: GuideBlock[] = [
    h3(FREE_ASCENDANCY_HEADING),
    paragraph(
      `${plural(f.free, "ascendancy point is", "ascendancy points are")} free. The search found no ascendancy node that raises this build's numbers in Path of Building.`,
    ),
  ];
  if (f.nodes.length === 0) {
    out.push(paragraph("The ascendancy has no other bigger node left to choose."));
    return out;
  }
  out.push(
    paragraph(
      `Some of these may still help in play, under conditions Path of Building does not assume. ${f.free === 1 ? "Take one" : "Take any"} you like:`,
    ),
    ...f.nodes.map(
      (n): GuideBlock => ({
        kind: "item",
        text: `${n.name}: ${n.stats.map(treeText).join("; ")}`,
        marker: "-",
        depth: 0,
      }),
    ),
  );
  return out;
}

/** The block at the top: what to play, from when, with what, how strong it gets. Every value is one the guide shows elsewhere. */
function glanceBlocks(guide: Guide): GuideBlock[] {
  const h = guide.header;
  const lines: string[] = [];
  const who = h.ascendancyName === "" ? h.className : `${h.className} / ${h.ascendancyName}`;
  const spans = guide.skillsWhileLeveling;
  const main = spans?.at(-1);
  const until =
    spans && spans.length > 1 && main
      ? `, from level ${main.from} (until then: ${[...new Set(spans.slice(0, -1).map((x) => x.name))].join(", ")})`
      : "";
  lines.push(h.skill ? `You play: ${h.skill.name} as ${who}${until}` : `You play: ${who}`);
  const gear = guide.gear;
  const weapons =
    gear?.pieces.filter((p) => p.slot.startsWith("Weapon")).map((p) => pieceName(gear, p)) ?? [];
  if (gear && weapons.length > 0) lines.push(`Weapon: ${weapons.join(" and ")}`);
  const top = gear ? gearPriorities(gear).slice(0, 3) : [];
  if (top.length > 0) lines.push(`Look first for: ${top.join("; ")}`);
  const lastStep = guide.sections.at(-1);
  const a = lastStep?.answer;
  if (lastStep && a) {
    const parts: string[] = [];
    const dps = shownStat(a.stats, "TotalDPS");
    if (a.skillUsable && dps !== null)
      parts.push(
        `${formatWholeNumber(dps)} damage${a.stats.DamageKind === "per minion" ? " per minion" : ""}`,
      );
    const ehp = shownStat(a.stats, "TotalEHP");
    if (ehp !== null) parts.push(`${formatWholeNumber(ehp)} survival (effective hit points)`);
    if (parts.length > 0) lines.push(`At level ${lastStep.level}: ${parts.join(", ")}`);
  }
  const maps = guide.sections.find((x) => x.maps !== undefined);
  if (maps) lines.push(`Maps start at level ${maps.level}`);
  const helpers = a?.helpers ?? [];
  if (helpers.length > 0) lines.push(`Helper skills: ${helpers.map((x) => x.name).join(", ")}`);
  if (guide.freeAscendancy)
    lines.push(
      `${plural(guide.freeAscendancy.free, "ascendancy point is", "ascendancy points are")} free: see the last step.`,
    );
  return [h2(AT_A_GLANCE_HEADING), ...bullets(lines)];
}

/** The sentence before the first list of nodes, once per guide. */
export const NODE_LIST_LEGEND =
  'Each numbered line is a bigger node to reach; "On the way" names the small nodes between it and what you already have. A line that starts "Towards" lists small nodes that lead to a bigger node you take in a later step (Intelligence ×18 means 18 small Intelligence nodes). Search the tree in the planner for a node\'s name to see where it is. The points are for the finished build from the first level on: nothing has to be refunded when the skill changes.';

/** What a Gem level is, in brackets after the first one. */
export const GEM_LEVEL_NOTE = "(how far your skill gem is levelled up by then)";

/** What the tier of a Support Gem is, the sentence under the first list of them. */
export const SUPPORT_TIER_SENTENCE =
  "The tier is the version of the Support Gem: tier 1 is the plain one, a higher tier is a stronger version of the same gem.";

/** The sentence under the quest rewards of the first step that has Weapon Set Passive Skill Points. */
export const WEAPON_SET_SENTENCE =
  "Weapon Set Passive Skill Points count as passive points in this guide: its lists spend them like any other point.";

/** The sentence after the resistance penalty of a step that has numbers. */
export const PENALTY_SENTENCE = 'The resistances under "Numbers" already include it.';

/** The rows of the numbers a step prints on its own: not the damage figure of a skill that gives none, and a row that is only above zero only then. */
function printedRows(a: NonNullable<GuideSection["answer"]>): StatKey[] {
  return ROWS.filter((row) => {
    if (row.key === "TotalDPS" && !a.skillUsable) return false;
    const v = shownStat(a.stats, row.key);
    return !row.onlyAboveZero || (v !== null && v > 0);
  }).map((row) => row.key);
}

/** The rows that fall between two steps of the same skill count for "lower": life, mana, defences and the resistances. */
const LOWER_KEYS: ReadonlyArray<StatKey> = [
  "Life",
  "Mana",
  "EnergyShield",
  "Armour",
  "Evasion",
  "TotalEHP",
  "FireResist",
  "ColdResist",
  "LightningResist",
  "ChaosResist",
];

/** The names of the figures that are lower than at the step before (the same skill), in the order of the numbers; empty when none. */
function lowerNames(s: GuideSection, before: GuideSection | undefined): string[] {
  const a = s.answer;
  const b = before?.answer;
  if (!a || !b || !before || skillOf(before) !== skillOf(s)) return [];
  return ROWS.filter((row) => LOWER_KEYS.includes(row.key))
    .filter((row) => (shownStat(a.stats, row.key) ?? 0) < (shownStat(b.stats, row.key) ?? 0))
    .map((row) => (row.unit === "%" ? `${row.label} resistance` : row.label));
}

/** The heading of the gear block; the same words in every layout. */
export const GEAR_HEADING = "Gear";

/** The heading of a step's gear lines. */
export const STEP_GEAR_HEADING = "Gear to look for at this level";

/**
 * What a step says about gear: the stats that bring most at its level and the weapon bases. The last step points to the
 * block "Gear", which holds its full list.
 */
function stepGearBlocks(a: NonNullable<GuideSection["answer"]>, fullListBelow: boolean): GuideBlock[] {
  const look = a.gearLook;
  if (look === undefined) return [];
  if (fullListBelow)
    return [
      h3(STEP_GEAR_HEADING),
      ...(look.upgrade !== undefined ? [paragraph(look.upgrade)] : []),
      paragraph(`The full list for this level is in the section "${GEAR_HEADING}" below.`),
    ];
  const out: GuideBlock[] = [h3(STEP_GEAR_HEADING)];
  if (look.upgrade !== undefined) out.push(paragraph(look.upgrade));
  if (look.lookFor.length > 0) out.push(...bullets(look.lookFor));
  if (look.weapons.length > 0)
    out.push(paragraph(`Weapons the numbers assume: ${look.weapons.join(" and ")}.`));
  if (look.uniques && look.uniques.length > 0) out.push(paragraph("Unique items:"), ...bullets(look.uniques));
  return out;
}

/** The sentence of the step where maps start. */
function mapsSentence(m: NonNullable<GuideSection["maps"]>): string {
  return `From here you run maps: the early endgame starts. Waystones go from tier ${m.firstTier} (area level ${m.firstAreaLevel}) to tier ${m.lastTier} (area level ${m.lastAreaLevel}).`;
}

/** What a step's heading says about the player: the step lies behind them, or it is the one they are in. */
export type StepMark = "behind" | "here";

/** The end of the heading of a step the player has left behind. */
export const BEHIND_MARK = "behind you";
/** The end of the heading of the step the player is in. */
export const HERE_MARK = "you are here";
/** The heading of the block that says where the player stands. */
export const WHERE_HEADING = "Where you are";

function sectionBlocks(
  s: GuideSection,
  first: boolean,
  main: string | null,
  gearBelow: boolean,
  needs: GuideNeeds | undefined,
  saysHow: boolean,
  mark: StepMark | null,
  ctx: StepContext,
): GuideBlock[] {
  // "Level 60" already names its level; an act's end gets it in brackets
  const heading =
    s.label === `Level ${s.level}` || /^Levels? \d+( to \d+)?: /.test(s.label)
      ? s.label
      : `${s.label} (level ${s.level})`;
  const out: GuideBlock[] = [
    h2(mark === null ? heading : `${heading}, ${mark === "here" ? HERE_MARK : BEHIND_MARK}`),
  ];
  out.push(
    paragraph(
      `Points: ${pointsPart(s.spent.passive, s.points.passive, "passive")}, ${pointsPart(s.spent.ascendancy, s.points.ascendancy, "ascendancy")}.` +
        (s.answer ? ` Gem level: ${s.answer.gemLevel}${ctx.gemLevelNote ? ` ${GEM_LEVEL_NOTE}` : ""}.` : ""),
    ),
  );
  // right under the points it explains, so that an assumed ascendancy point is seen where the step counts it
  for (const line of ctx.ascendancyLines) out.push(paragraph(line));
  if (s.maps) out.push(paragraph(mapsSentence(s.maps)));
  out.push(...skillLineBlocks(s, main, ctx.before, ctx.spans));
  out.push(h3("Take these nodes in this order"));
  if (s.passiveNodes.length === 0 && s.ascendancyNodes.length === 0) out.push(paragraph("No new nodes."));
  else {
    if (ctx.legend) out.push(paragraph(NODE_LIST_LEGEND));
    if (s.passiveNodes.length > 0) out.push(...nodeList(s.passiveNodes, ctx.towardsPassive));
    if (s.ascendancyNodes.length > 0)
      out.push(paragraph("Ascendancy:"), ...nodeList(s.ascendancyNodes, ctx.towardsAscendancy));
  }
  const a = s.answer;
  if (a !== null) {
    out.push(h3("Support Gems"));
    const added = new Set(a.supportsAdded.map((g) => g.id));
    out.push({
      kind: "group",
      text: s.standIn?.name ?? main ?? "Main skill",
      role: s.standIn ? "skill for these levels" : "main skill",
      isNew: false,
      supports: a.supports.map((g) => {
        const isNew = added.has(g.id);
        return {
          name: g.name,
          tier: g.tier,
          isNew,
          ...(isNew && typeof g.adds === "number" && { note: supportAddsNote(g.adds) }),
        };
      }),
    });
    if (a.supports.length > 0 && ctx.tierNote) out.push(paragraph(SUPPORT_TIER_SENTENCE));
    if (a.supportsRemoved.length > 0)
      out.push(paragraph(`Leaves: ${a.supportsRemoved.map((g) => g.name).join(", ")}`));
    // a step with the skill of the step before and the same Support Gems says so, instead of saying nothing
    if (
      ctx.before?.answer &&
      skillOf(ctx.before) === skillOf(s) &&
      a.supportsAdded.length === 0 &&
      a.supportsRemoved.length === 0
    )
      out.push(paragraph("No change since the step before."));
    out.push(...helperBlocks(a, first, s.level));
    out.push(...triggerBlocks(a, needs, main, saysHow));
    out.push(...stepGearBlocks(a, gearBelow));
    out.push(h3("Numbers"));
    const rows: string[] = [];
    for (const row of ROWS) {
      if (row.key === "TotalDPS" && !a.skillUsable) continue;
      const v = shownStat(a.stats, row.key);
      if (row.onlyAboveZero && !(v !== null && v > 0)) {
        // a line that some step prints is printed in every step, with the engine's number or 0
        if (ctx.rows.has(row.key)) rows.push(`${rowLabel(row, a.stats)}: 0${row.unit ?? ""}`);
        continue;
      }
      rows.push(`${rowLabel(row, a.stats)}: ${formatWholeNumber(v)}${v === null ? "" : (row.unit ?? "")}`);
    }
    const hitLine = maxHitLine(a.maxHit);
    if (hitLine !== null) rows.push(hitLine);
    out.push(...bullets(rows));
    const hitSentence = weakElementSentence(a.maxHit);
    if (hitSentence !== null) out.push(paragraph(hitSentence));
    const lower = lowerNames(s, ctx.before);
    if (lower.length > 0)
      out.push(
        paragraph(
          `Lower than in the step before: ${lower.join(", ")}. Each step is calculated on its own: its gear is made new for the level, and its helper skills can differ.`,
        ),
      );
  }
  if (s.questRewards.length > 0) out.push(h3("Quest rewards"), ...s.questRewards.flatMap(questBlocks));
  if (ctx.weaponSetNote) out.push(paragraph(WEAPON_SET_SENTENCE));
  if (s.resistancePenalty !== null)
    out.push(
      h3("Resistance penalty"),
      paragraph(a !== null ? `${s.resistancePenalty.label}. ${PENALTY_SENTENCE}` : s.resistancePenalty.label),
    );
  if (s.notes.length > 0) out.push(h3("Notes"), ...bullets(s.notes));
  if (ctx.free) out.push(...freeAscendancyBlocks(ctx.free));
  return out;
}

function gearBlocks(gear: GuideGear, level: number): GuideBlock[] {
  const out: GuideBlock[] = [
    h2(GEAR_HEADING),
    paragraph(gearIntro(gear.tier, level)),
    h3(GEAR_HOW_HEADING),
    paragraph(gearHow(gear.tier, gear.facts)),
  ];
  const priorities = gearPriorities(gear);
  if (priorities.length > 0) out.push(h3("Priorities"), ...bullets(priorities));
  out.push(h3("Per slot"));
  for (const piece of gear.pieces) {
    out.push({ kind: "item", text: `${piece.slot}: ${pieceName(gear, piece)}`, marker: "-", depth: 0 });
    for (const line of uniqueSlotLines(gear, piece.slot))
      out.push({ kind: "item", text: line, marker: "-", depth: 1 });
    const requires = requirementLine(piece.requires);
    if (requires !== "") out.push({ kind: "item", text: requires, marker: "-", depth: 1 });
    const runes = runeLine(piece);
    if (runes !== "") out.push({ kind: "item", text: runes, marker: "-", depth: 1 });
    const { lookFor, alsoAssumed } =
      piece.unique === true ? { lookFor: [], alsoAssumed: [] } : gearSlotLines(piece);
    if (lookFor.length > 0)
      out.push({ kind: "item", text: `Look for: ${lookFor.join(", ")}`, marker: "-", depth: 1 });
    if (alsoAssumed.length > 0)
      out.push({ kind: "item", text: `Also assumed: ${alsoAssumed.join(", ")}`, marker: "-", depth: 1 });
  }
  if (gear.check.length > 0) {
    out.push(h3("Resistances"), ...bullets(gearCheckLines(gear)));
    for (const sentence of gearCheckSentences(gear)) out.push(paragraph(sentence));
  }
  return out;
}

/** What `guideBlocks` takes besides the guide. */
export interface GuideBlocksOptions {
  /** The level the player's character has; a display input only. Absent, null or 1: no marks, the blocks of the guide alone. */
  playerLevel?: number | null;
  /** The unique items measured for this build (`uniqueSession`); a display input only. Absent: no block, the blocks of the guide alone. */
  uniques?: UniqueFindings | null;
}

/** The heading of the block about unique items worth looking for. */
export const UNIQUES_HEADING = "Unique items worth looking for";

const UNIQUES_BETTER_MAX = 6;
const UNIQUES_TRADE_MAX = 3;
const UNIQUES_ATTRIBUTES_MAX = 3;

/** A change (ratio minus one) as "+12.3 %"; between -0.5 % and +0.5 % it reads "about the same". */
function changeText(ratio: number | null, what: string): string {
  if (ratio === null) return `${what} not measured`;
  const pct = ratio * 100;
  if (pct > -0.5 && pct < 0.5) return `${what} about the same`;
  return `${pct > 0 ? "+" : ""}${formatGuideNumber(pct)}% ${what}`;
}

const UNIQUE_LISTS: ReadonlyArray<{
  heading: string;
  verdict: UniqueRow["verdict"];
  max: number;
  /** One paragraph before the rows of the list. */
  note?: string;
}> = [
  { heading: "Better than the assumed piece", verdict: "better", max: UNIQUES_BETTER_MAX },
  { heading: "More damage, less survival", verdict: "trade", max: UNIQUES_TRADE_MAX },
  {
    heading: "Would help, but your build lacks the attributes",
    verdict: "attributes",
    max: UNIQUES_ATTRIBUTES_MAX,
    note: "Wear one in the planner and run Optimise: it can switch attribute nodes you already have to the missing attribute.",
  },
];

/** The rows the block shows, in its order, with the limit of each list; the summary of `get_guide` shows the same ones. */
export function shownUniqueRows(u: UniqueFindings): UniqueRow[] {
  return UNIQUE_LISTS.flatMap((l) => u.rows.filter((r) => r.verdict === l.verdict).slice(0, l.max));
}

/** "needs 29 more Strength and 4 more Dexterity" for a row of the attributes list; empty when nothing is missing. */
export function uniqueMissing(row: UniqueRow): string {
  return missingText(row);
}

const ATTRIBUTE_WORDS = { str: "Strength", dex: "Dexterity", int: "Intelligence" } as const;

/** "needs 29 more Strength and 4 more Dexterity". */
function missingText(row: UniqueRow): string {
  const parts = row.unmetAttributes.map(
    (m) => `${formatGuideNumber(Math.max(0, m.required - m.have))} more ${ATTRIBUTE_WORDS[m.attribute]}`,
  );
  return parts.length === 0 ? "" : `needs ${parts.join(" and ")}`;
}

function uniqueRowBlocks(row: UniqueRow, withMissing: boolean): GuideBlock[] {
  const numbers = `${changeText(row.damageChange, "damage")}, ${changeText(row.survivalChange, "survival")}`;
  const missing = withMissing ? missingText(row) : "";
  const out: GuideBlock[] = [
    {
      kind: "item",
      text: `${row.slot}: ${row.name} (from level ${row.levelRequirement}): ${numbers}${missing === "" ? "" : `; ${missing}`}`,
      marker: "-",
      depth: 0,
    },
  ];
  for (const line of row.notCalculated)
    out.push({ kind: "item", text: `Not in the numbers: ${line}`, marker: "-", depth: 1 });
  if (row.grantsSkill !== null)
    out.push({ kind: "item", text: `Grants the skill ${row.grantsSkill}`, marker: "-", depth: 1 });
  return out;
}

/** The block of unique items: what each was measured as, in the order the findings keep, with the limits of each list. */
function uniquesBlocks(u: UniqueFindings): GuideBlock[] {
  const out: GuideBlock[] = [
    h2(UNIQUES_HEADING),
    paragraph(
      "This build does not need any of them. Each item below was measured on this build with the item worn and the rest of the gear chosen again around it; a number is what the build shows when you wear the item.",
    ),
  ];
  let shown = 0;
  for (const l of UNIQUE_LISTS) {
    const rows = u.rows.filter((r) => r.verdict === l.verdict).slice(0, l.max);
    if (rows.length === 0) continue;
    shown += rows.length;
    out.push(
      h3(l.heading),
      ...(l.note ? [paragraph(l.note)] : []),
      ...rows.flatMap((r) => uniqueRowBlocks(r, l.verdict === "attributes")),
    );
  }
  if (shown === 0)
    out.push(
      paragraph(
        `None of the ${formatGuideNumber(u.measured)} items measured in full (of ${formatGuideNumber(u.candidates)} looked at) beats the assumed gear for this build.`,
      ),
    );
  out.push(
    paragraph(
      'Found one? Wear it in the planner (under "Assumed gear") and the whole build is calculated with it.',
    ),
  );
  return out;
}

/** The highest level a character has. */
export const MAX_PLAYER_LEVEL = 100;

/** How far a character with the points of a level is along one list of the step's nodes (passive or ascendancy). */
export interface NodeProgress {
  /** The first `taken` of the step's `of` nodes. */
  taken: number;
  of: number;
  /** The last node reached that is not small; null when there is none among the step's nodes reached. */
  lastBigNode: string | null;
  /** The next node that is not small in the order, and how many points away it is; null when there is none. */
  next: { name: string; pointsAway: number } | null;
}

/** What the guide says about the player's step: what lies behind, where the level's points reach, and what the step works towards. */
export interface WhereYouAre {
  /** The level the player named. */
  level: number;
  /** The step the player is in, counted from 1 (the guide's checkpoints). */
  checkpoint: number;
  checkpoints: number;
  /** The step covers the levels `from` to `to`. */
  from: number;
  to: number;
  /** The level is above the build's level: the last step applies. */
  aboveBuild: boolean;
  have: {
    /** What the steps before this one hold, at their end level; null for the first step. */
    behind: {
      level: number;
      passivePoints: number;
      ascendancyPoints: number;
      /** The last node that is not small in the steps before this one; null when there is none. */
      lastBigNode: string | null;
    } | null;
    /** The quest rewards up to the player's level, up to this step, as the guide names them. */
    questRewards: string[];
    /** At the player's level: the points a character has and how far they reach in the step; absent when the guide has no points per level. */
    atLevel?: {
      passivePoints: number;
      ascendancyPoints: number;
      passive: NodeProgress;
      ascendancy: NodeProgress;
    };
  };
  /** What the step is calculated for: its end level (`to`). */
  towards: {
    /** The points the build spends by the step's end. */
    passivePoints: number;
    ascendancyPoints: number;
    skill: string | null;
    supportGems: string[];
    /** Present only when the step has one (null: none is usable yet). */
    triggerSkill?: string | null;
    helperSkills?: string[];
  };
}

/** True for a level that marks a step: a whole number from 2 to 100 (level 1 is where every guide starts). */
export const isMarkingLevel = (level: unknown): level is number =>
  typeof level === "number" && Number.isInteger(level) && level >= 2 && level <= MAX_PLAYER_LEVEL;

/**
 * The step a player of this level is in: the first step whose end level is not below theirs, so a level at the boundary
 * belongs to the step that ends there; above the last step's level the last step. -1 when the guide has no step.
 */
export function stepOfLevel(guide: Guide, level: number): number {
  if (guide.sections.length === 0) return -1;
  const i = guide.sections.findIndex((s) => s.level >= level);
  return i === -1 ? guide.sections.length - 1 : i;
}

/** The head of a quest reward line, as the guide's own list names it. */
const questHead = (q: GuideQuestReward): string => (questBlocks(q)[0] as GuideBlock).text;

/**
 * How far `points` points reach along the nodes of a step. `before` points were spent in the steps before; `later` are the
 * nodes of the steps after (for the next node that is not small). A build that spends fewer points than the level gives has
 * no more nodes: the smaller number counts.
 */
function progressOf(
  points: number,
  before: number,
  step: readonly OrderNode[],
  later: readonly OrderNode[],
): NodeProgress {
  const taken = nodesForPoints(step, Math.max(0, points - before));
  const reached = step.slice(0, taken).filter((n) => n.kind !== "small");
  const ahead = [...step.slice(taken), ...later];
  const at = ahead.findIndex((n) => n.kind !== "small");
  const nextNode = ahead[at];
  return {
    taken,
    of: step.length,
    lastBigNode: reached.at(-1)?.name ?? null,
    next: nextNode ? { name: nextNode.name, pointsAway: at + 1 } : null,
  };
}

/** The facts of "Where you are" for a level; null when the level marks nothing or the guide has no step. */
export function whereYouAre(guide: Guide, playerLevel: unknown): WhereYouAre | null {
  if (!isMarkingLevel(playerLevel)) return null;
  const at = stepOfLevel(guide, playerLevel);
  if (at < 0) return null;
  const s = guide.sections[at] as GuideSection;
  const before = guide.sections[at - 1];
  const a = s.answer;
  const earlier = guide.sections.slice(0, at);
  const later = guide.sections.slice(at + 1);
  const lastBig = earlier
    .flatMap((x) => x.passiveNodes)
    .filter((n) => n.kind !== "small")
    .at(-1);
  const byLevel = guide.pointsByLevel;
  const given = byLevel?.[Math.min(playerLevel, byLevel.length) - 1];
  const spentBefore = {
    passive: earlier.reduce((n, x) => n + pointsOfNodes(x.passiveNodes, x.passiveNodes.length), 0),
    ascendancy: earlier.reduce((n, x) => n + pointsOfNodes(x.ascendancyNodes, x.ascendancyNodes.length), 0),
  };
  return {
    level: playerLevel,
    checkpoint: at + 1,
    checkpoints: guide.sections.length,
    from: before ? before.level + 1 : 1,
    to: s.level,
    aboveBuild: playerLevel > s.level && at === guide.sections.length - 1,
    have: {
      behind: before
        ? {
            level: before.level,
            passivePoints: before.spent.passive,
            ascendancyPoints: before.spent.ascendancy,
            lastBigNode: lastBig?.name ?? null,
          }
        : null,
      questRewards: guide.sections
        .slice(0, at + 1)
        .flatMap((x) => x.questRewards)
        .filter((q) => q.areaLevel <= playerLevel)
        .map(questHead),
      ...(given && {
        atLevel: {
          passivePoints: given.passive,
          ascendancyPoints: given.ascendancy,
          passive: progressOf(
            given.passive,
            spentBefore.passive,
            s.passiveNodes,
            later.flatMap((x) => x.passiveNodes),
          ),
          ascendancy: progressOf(
            given.ascendancy,
            spentBefore.ascendancy,
            s.ascendancyNodes,
            later.flatMap((x) => x.ascendancyNodes),
          ),
        },
      }),
    },
    towards: {
      passivePoints: s.spent.passive,
      ascendancyPoints: s.spent.ascendancy,
      skill: s.standIn?.name ?? guide.header.skill?.name ?? null,
      supportGems: a ? a.supports.map((g) => g.name) : [],
      ...(a?.trigger !== undefined && { triggerSkill: a.trigger?.name ?? null }),
      ...(a?.helpers && a.helpers.length > 0 && { helperSkills: a.helpers.map((x) => x.name) }),
    },
  };
}

/** The lines about one list of nodes: how far the level's points reach in the step, the last big node reached and the next one. */
function progressLines(word: string, p: NodeProgress): string[] {
  if (p.of === 0) return [];
  const kind = word.toLowerCase();
  const nodes = plural(p.of, `${kind} node`, `${kind} nodes`);
  const out = [
    p.taken === 0
      ? `None of this step's ${nodes} yet`
      : p.taken >= p.of
        ? `All of this step's ${nodes}`
        : `The first ${p.taken} of this step's ${nodes}, in the order the step lists them`,
  ];
  if (p.lastBigNode !== null) out.push(`Last big ${word.toLowerCase()} node reached: ${p.lastBigNode}`);
  if (p.next !== null)
    out.push(
      `Next big ${word.toLowerCase()} node: ${p.next.name}, ${plural(p.next.pointsAway, "point", "points")} away`,
    );
  return out;
}

/** The block "Where you are": what lies behind, where the level's points reach and what the step works towards. */
function whereBlocks(w: WhereYouAre): GuideBlock[] {
  const h = w.have;
  const t = w.towards;
  const out: GuideBlock[] = [
    h2(WHERE_HEADING),
    paragraph(
      `You are level ${w.level}. That is step ${w.checkpoint} of ${w.checkpoints} of this guide: level ${w.from} to ${w.to}.` +
        (w.aboveBuild ? ` Your level is above the build's level, so the last step applies.` : ""),
    ),
  ];
  const at = h.atLevel;
  if (at) {
    out.push(
      paragraph(
        `At level ${w.level} a character has ${plural(at.passivePoints, "passive point", "passive points")} and ${plural(at.ascendancyPoints, "ascendancy point", "ascendancy points")}, when the quest rewards up to here are taken.`,
      ),
      ...bullets([...progressLines("Passive", at.passive), ...progressLines("Ascendancy", at.ascendancy)]),
    );
  }
  if (h.behind) {
    const lines = [
      `Passive points spent: ${formatGuideNumber(h.behind.passivePoints)}`,
      `Ascendancy points spent: ${formatGuideNumber(h.behind.ascendancyPoints)}`,
    ];
    if (h.behind.lastBigNode !== null) lines.push(`Last big node: ${h.behind.lastBigNode}`);
    out.push(paragraph(`Behind you (by level ${h.behind.level}):`), ...bullets(lines));
  }
  if (h.questRewards.length > 0)
    out.push(
      paragraph("Quest rewards up to your level:"),
      ...h.questRewards.map((text): GuideBlock => ({ kind: "item", text, marker: "-", depth: 0 })),
    );
  const towards: string[] = [
    `Passive points spent: ${formatGuideNumber(t.passivePoints)}`,
    `Ascendancy points spent: ${formatGuideNumber(t.ascendancyPoints)}`,
  ];
  if (t.skill !== null) towards.push(`Skill: ${t.skill}`);
  if (t.supportGems.length > 0) towards.push(`Support Gems: ${t.supportGems.join(", ")}`);
  if (t.triggerSkill !== undefined) towards.push(`Trigger skill: ${t.triggerSkill ?? "none usable yet"}`);
  if (t.helperSkills) towards.push(`Helper skills: ${t.helperSkills.join(", ")}`);
  out.push(paragraph(`This step works towards (level ${w.to}):`), ...bullets(towards));
  out.push(
    paragraph(
      "If your character looks different, moving passive points costs gold. Following the guide from the next step on works too.",
    ),
  );
  return out;
}

/**
 * The guide as a flat list of blocks, in the order of the Markdown text. The same guide always gives the same list. With a
 * `playerLevel` of 2 or more the block "Where you are" follows the opening blocks and the headings of the steps carry
 * "(behind you)" and "(you are here)"; nothing is left out, and without a level the list is the one without options.
 */
export function guideBlocks(guide: Guide, options?: GuideBlocksOptions): GuideBlock[] {
  const where = whereYouAre(guide, options?.playerLevel);
  const hereAt = where ? where.checkpoint - 1 : -1;
  const h = guide.header;
  const out: GuideBlock[] = [
    title(
      `Leveling guide: ${h.className}${h.ascendancyName === "" ? "" : ` / ${h.ascendancyName}`}, ${h.skill?.name ?? "no skill"}`,
    ),
  ];
  if (h.dataNote) out.push(paragraph(h.dataNote));
  out.push(...glanceBlocks(guide));
  out.push(...skillsWhileLevelingBlocks(guide.skillsWhileLeveling));
  if (where) out.push(...whereBlocks(where));
  // how the trigger skill is chosen is said once, at the first step that names one
  const firstTrigger = guide.sections.findIndex((x) => x.answer?.trigger);
  // what only the whole guide knows: the first list of nodes, the first Weapon Set Passive Skill Points, the rows that some step prints
  const firstList = guide.sections.findIndex((x) => x.passiveNodes.length + x.ascendancyNodes.length > 0);
  const firstWeaponSet = guide.sections.findIndex((x) => x.questRewards.some((q) => q.weaponSetPoints > 0));
  const firstGemLevel = guide.sections.findIndex((x) => x.answer !== null);
  const firstTier = guide.sections.findIndex((x) => (x.answer?.supports.length ?? 0) > 0);
  const rows = new Set<StatKey>(guide.sections.flatMap((x) => (x.answer ? printedRows(x.answer) : [])));
  // the next node that is not small in the order after a step, per list
  const nextBig = (list: (x: GuideSection) => OrderNode[], from: number): string | null =>
    guide.sections
      .slice(from + 1)
      .flatMap(list)
      .find((n) => n.kind !== "small")?.name ?? null;
  for (const [i, s] of guide.sections.entries())
    out.push(
      ...sectionBlocks(
        s,
        i === 0,
        h.skill?.name ?? null,
        guide.gear !== undefined && i === guide.sections.length - 1,
        guide.needs,
        i === firstTrigger,
        hereAt < 0 ? null : i < hereAt ? "behind" : i === hereAt ? "here" : null,
        {
          before: guide.sections[i - 1],
          spans: guide.skillsWhileLeveling,
          towardsPassive: nextBig((x) => x.passiveNodes, i),
          towardsAscendancy: nextBig((x) => x.ascendancyNodes, i),
          legend: i === firstList,
          weaponSetNote: i === firstWeaponSet,
          gemLevelNote: i === firstGemLevel,
          tierNote: i === firstTier,
          rows,
          ascendancyLines: ascendancyLinesOf(guide, i),
          free: i === guide.sections.length - 1 ? (guide.freeAscendancy ?? null) : null,
        },
      ),
    );
  if (guide.notOrdered.length > 0) {
    out.push(
      h2("Not placed in the order"),
      paragraph("Take these with the last checkpoint, in any order that stays connected."),
      ...nodeList(guide.notOrdered),
    );
  }
  if (guide.gear) out.push(...gearBlocks(guide.gear, guide.sections.at(-1)?.level ?? h.level));
  if (options?.uniques) out.push(...uniquesBlocks(options.uniques));
  if (guide.howToPlay !== null && guide.howToPlay.length > 0)
    out.push(
      h2(HOW_TO_PLAY_HEADING),
      paragraph(ROTATION_SENTENCE),
      ...guide.howToPlay.map(
        (step, i): GuideBlock => ({
          kind: "item",
          text: stepText(step),
          marker: `${i + 1}.`,
          depth: 0,
        }),
      ),
    );
  out.push(
    h2(ABOUT_HEADING),
    ...bullets([
      `Format: ${h.format}`,
      `Game version: ${h.gameVersion ?? "unknown"}`,
      `App version: ${h.appVersion}`,
      `Path of Building 2 commit: ${h.pobCommit}`,
      `Upstream commit: ${h.upstreamCommit}`,
      `Engine id: ${h.engineId}`,
      `Rules id: ${h.rulesId}`,
      `Campaign facts id: ${h.campaignId ?? "none"}`,
      `Input id: ${h.inputId}`,
      `Build level: ${h.level}`,
      `Gear tier: ${h.gearTier ?? "own items"}`,
      `Excluded Support Gems: ${h.excludedSupports.length === 0 ? "none" : h.excludedSupports.join(", ")}`,
      `Goal: ${h.goal}`,
      ...(h.helpers
        ? [
            "Helper skills: on",
            `Left-out helper skills: ${h.excludedHelpers.length === 0 ? "none" : h.excludedHelpers.join(", ")}`,
          ]
        : []),
    ]),
  );
  const saysAdds = out.some((b) => b.kind === "group" && b.supports?.some((g) => g.note !== undefined));
  if (guide.assumptions.length > 0 || saysAdds) out.push(h2(ASSUMPTIONS_HEADING));
  if (guide.assumptions.length > 0) out.push(...bullets(guide.assumptions));
  if (saysAdds) out.push(paragraph(SUPPORT_ADDS_SENTENCE));
  return out;
}
