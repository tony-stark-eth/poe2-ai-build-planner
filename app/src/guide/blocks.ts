import type { StatKey } from "../engine/protocol";
import type { Guide, GuideQuestReward, GuideSection, OrderNode } from "./guide";

/** One block of the guide: what `guideText` and `guidePdf` both lay out. All wording, number formats and orders live here. */
export type GuideBlock =
  | { kind: "title" | "h2" | "h3" | "paragraph"; text: string }
  | { kind: "item"; text: string; marker: string; depth: 0 | 1 };

/** A number in a fixed form: comma for thousands, at most one decimal with a point; a dash where there is none. */
export function formatGuideNumber(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "-";
  const tenths = Math.round(Math.abs(value) * 10);
  const whole = String(Math.floor(tenths / 10)).replace(/\B(?=(\d{3})+$)/g, ",");
  const decimal = tenths % 10;
  return `${value < 0 && tenths > 0 ? "-" : ""}${whole}${decimal > 0 ? `.${decimal}` : ""}`;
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

/** One run of small nodes with the same text, as "Spell Damage (3 nodes)" or "Intelligence (3 attribute nodes)". */
function smallNodeTexts(nodes: readonly OrderNode[]): string[] {
  const runs: { text: string; attribute: boolean; count: number }[] = [];
  for (const n of nodes) {
    const attribute = n.attribute !== undefined;
    const text = attribute ? capital(n.attribute as string) : n.name;
    const last = runs[runs.length - 1];
    if (last && last.text === text && last.attribute === attribute) last.count += 1;
    else runs.push({ text, attribute, count: 1 });
  }
  return runs.map((r) => {
    if (r.attribute)
      return r.count === 1 ? `${r.text} (attribute node)` : `${r.text} (${r.count} attribute nodes)`;
    return r.count === 1 ? r.text : `${r.text} (${r.count} nodes)`;
  });
}

/**
 * The order told through the notable nodes: one numbered item per node that is not small, with the small nodes taken since
 * the previous item after it ("On the way: ..."); small nodes after the last big one end as "Then: ...". No ids.
 */
const nodeList = (nodes: OrderNode[]): GuideBlock[] => {
  const texts: string[] = [];
  let small: OrderNode[] = [];
  for (const n of nodes) {
    if (n.kind === "small") {
      small.push(n);
      continue;
    }
    texts.push(small.length > 0 ? `${n.name}. On the way: ${smallNodeTexts(small).join(", ")}` : n.name);
    small = [];
  }
  if (small.length > 0) texts.push(`Then: ${smallNodeTexts(small).join(", ")}`);
  return texts.map((text, i) => ({ kind: "item", text, marker: `${i + 1}.`, depth: 0 }));
};

/** "18 passive" when the build spends what the level gives, "17 of 18 passive" when it spends less. */
const pointsPart = (spent: number, given: number, word: string) =>
  `${spent < given ? `${formatGuideNumber(spent)} of ` : ""}${formatGuideNumber(given)} ${word}`;

function questText(q: GuideQuestReward): string {
  let line = `Act ${q.act}, area level ${q.areaLevel}: ${q.description ?? "Quest"}`;
  if (q.reward !== null) line += `. Reward: ${q.reward}`;
  if (q.options.length > 0) line += `. Choose one: ${q.options.join("; ")}`;
  if (q.weaponSetPoints > 0) line += ` (${plural(q.weaponSetPoints, "passive point", "passive points")})`;
  return line;
}

function sectionBlocks(s: GuideSection): GuideBlock[] {
  // "Level 60" already names its level; an act's end gets it in brackets
  const out: GuideBlock[] = [h2(s.label === `Level ${s.level}` ? s.label : `${s.label} (level ${s.level})`)];
  out.push(
    paragraph(
      `Points: ${pointsPart(s.spent.passive, s.points.passive, "passive")}, ${pointsPart(s.spent.ascendancy, s.points.ascendancy, "ascendancy")}.` +
        (s.answer ? ` Gem level: ${s.answer.gemLevel}.` : ""),
    ),
  );
  out.push(h3("Take these nodes in this order"));
  if (s.passiveNodes.length === 0 && s.ascendancyNodes.length === 0) out.push(paragraph("No new nodes."));
  else {
    if (s.passiveNodes.length > 0) out.push(...nodeList(s.passiveNodes));
    if (s.ascendancyNodes.length > 0) out.push(paragraph("Ascendancy:"), ...nodeList(s.ascendancyNodes));
  }
  const a = s.answer;
  if (a !== null) {
    out.push(h3("Support Gems"));
    if (a.supports.length === 0) out.push(paragraph("None."));
    else out.push(...bullets(a.supports.map((g) => `${g.name} (tier ${g.tier})`)));
    if (a.supportsAdded.length > 0)
      out.push(paragraph(`New: ${a.supportsAdded.map((g) => g.name).join(", ")}`));
    if (a.supportsRemoved.length > 0)
      out.push(paragraph(`Leaves: ${a.supportsRemoved.map((g) => g.name).join(", ")}`));
    out.push(h3("Numbers"));
    const rows: string[] = [];
    for (const row of ROWS) {
      if (row.key === "TotalDPS" && !a.skillUsable) continue;
      const v = a.stats[row.key];
      if (row.onlyAboveZero && !(v !== null && v > 0)) continue;
      rows.push(`${row.label}: ${formatGuideNumber(v)}${v === null ? "" : (row.unit ?? "")}`);
    }
    out.push(...bullets(rows));
  }
  if (s.questRewards.length > 0) out.push(h3("Quest rewards"), ...bullets(s.questRewards.map(questText)));
  if (s.resistancePenalty !== null) out.push(h3("Resistance penalty"), paragraph(s.resistancePenalty.label));
  if (s.notes.length > 0) out.push(h3("Notes"), ...bullets(s.notes));
  return out;
}

/** The guide as a flat list of blocks, in the order of the Markdown text. The same guide always gives the same list. */
export function guideBlocks(guide: Guide): GuideBlock[] {
  const h = guide.header;
  const out: GuideBlock[] = [
    title(
      `Leveling guide: ${h.className}${h.ascendancyName === "" ? "" : ` / ${h.ascendancyName}`}, ${h.skill?.name ?? "no skill"}`,
    ),
  ];
  for (const s of guide.sections) out.push(...sectionBlocks(s));
  if (guide.notOrdered.length > 0) {
    out.push(
      h2("Not placed in the order"),
      paragraph("Take these with the last checkpoint, in any order that stays connected."),
      ...nodeList(guide.notOrdered),
    );
  }
  out.push(
    h2(ABOUT_HEADING),
    ...bullets([
      `Format: ${h.format}`,
      `Game version: ${h.gameVersion ?? "unknown"}`,
      `Path of Building 2 commit: ${h.pobCommit}`,
      `Upstream commit: ${h.upstreamCommit}`,
      `Rules id: ${h.rulesId}`,
      `Campaign facts id: ${h.campaignId ?? "none"}`,
      `Input id: ${h.inputId}`,
      `Build level: ${h.level}`,
      `Gear tier: ${h.gearTier ?? "own items"}`,
      `Excluded Support Gems: ${h.excludedSupports.length === 0 ? "none" : h.excludedSupports.join(", ")}`,
      `Goal: ${h.goal}`,
    ]),
  );
  if (guide.assumptions.length > 0) out.push(h2(ASSUMPTIONS_HEADING), ...bullets(guide.assumptions));
  return out;
}
