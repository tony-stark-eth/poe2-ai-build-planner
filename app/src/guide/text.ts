import type { StatKey } from "../engine/protocol";
import type { Guide, GuideQuestReward, GuideSection, OrderNode } from "./guide";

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

const plural = (n: number, one: string, many: string) => `${formatGuideNumber(n)} ${n === 1 ? one : many}`;

const capital = (s: string) => `${s.charAt(0).toUpperCase()}${s.slice(1)}`;

const nodeList = (nodes: OrderNode[]) =>
  nodes.map(
    (n, i) => `${i + 1}. ${n.name} (${n.id})${n.attribute === undefined ? "" : `: ${capital(n.attribute)}`}`,
  );

/** "18 passive" when the build spends what the level gives, "17 of 18 passive" when it spends less. */
const pointsPart = (spent: number, given: number, word: string) =>
  `${spent < given ? `${formatGuideNumber(spent)} of ` : ""}${formatGuideNumber(given)} ${word}`;

function questLine(q: GuideQuestReward): string {
  let line = `- Act ${q.act}, area level ${q.areaLevel}: ${q.description ?? "Quest"}`;
  if (q.reward !== null) line += `. Reward: ${q.reward}`;
  if (q.options.length > 0) line += `. Choose one: ${q.options.join("; ")}`;
  if (q.weaponSetPoints > 0) line += ` (${plural(q.weaponSetPoints, "passive point", "passive points")})`;
  return line;
}

function sectionLines(s: GuideSection): string[] {
  const out = [`## ${s.label} (level ${s.level})`, ""];
  out.push(
    `Points: ${pointsPart(s.spent.passive, s.points.passive, "passive")}, ${pointsPart(s.spent.ascendancy, s.points.ascendancy, "ascendancy")}.` +
      (s.answer ? ` Gem level: ${s.answer.gemLevel}.` : ""),
    "",
  );
  out.push("### Take these nodes in this order", "");
  if (s.passiveNodes.length === 0 && s.ascendancyNodes.length === 0) out.push("No new nodes.");
  else {
    if (s.passiveNodes.length > 0) out.push(...nodeList(s.passiveNodes));
    if (s.ascendancyNodes.length > 0) {
      if (s.passiveNodes.length > 0) out.push("");
      out.push("Ascendancy:", "", ...nodeList(s.ascendancyNodes));
    }
  }
  out.push("");
  const a = s.answer;
  if (a !== null) {
    out.push("### Support Gems", "");
    if (a.supports.length === 0) out.push("None.");
    else out.push(...a.supports.map((g) => `- ${g.name} (tier ${g.tier})`));
    if (a.supportsAdded.length > 0) out.push("", `New: ${a.supportsAdded.map((g) => g.name).join(", ")}`);
    if (a.supportsRemoved.length > 0)
      out.push("", `Leaves: ${a.supportsRemoved.map((g) => g.name).join(", ")}`);
    out.push("", "### Numbers", "");
    for (const row of ROWS) {
      if (row.key === "TotalDPS" && !a.skillUsable) continue;
      const v = a.stats[row.key];
      if (row.onlyAboveZero && !(v !== null && v > 0)) continue;
      out.push(`- ${row.label}: ${formatGuideNumber(v)}${v === null ? "" : (row.unit ?? "")}`);
    }
    out.push("");
  }
  if (s.questRewards.length > 0) out.push("### Quest rewards", "", ...s.questRewards.map(questLine), "");
  if (s.resistancePenalty !== null) out.push("### Resistance penalty", "", s.resistancePenalty.label, "");
  if (s.notes.length > 0) out.push("### Notes", "", ...s.notes.map((n) => `- ${n}`), "");
  return out;
}

/** The guide as Markdown in English. The same guide always gives the same string; it ends with one newline. */
export function guideText(guide: Guide): string {
  const h = guide.header;
  const out: string[] = [
    `# Leveling guide: ${h.className}${h.ascendancyName === "" ? "" : ` / ${h.ascendancyName}`}, ${h.skill?.name ?? "no skill"}`,
    "",
    `- Format: ${h.format}`,
    `- Game version: ${h.gameVersion ?? "unknown"}`,
    `- Path of Building 2 commit: ${h.pobCommit}`,
    `- Upstream commit: ${h.upstreamCommit}`,
    `- Rules id: ${h.rulesId}`,
    `- Campaign facts id: ${h.campaignId ?? "none"}`,
    `- Input id: ${h.inputId}`,
    `- Build level: ${h.level}`,
    `- Gear tier: ${h.gearTier ?? "own items"}`,
    `- Excluded Support Gems: ${h.excludedSupports.length === 0 ? "none" : h.excludedSupports.join(", ")}`,
    `- Goal: ${h.goal}`,
    "",
  ];
  if (guide.assumptions.length > 0)
    out.push("## Assumptions", "", ...guide.assumptions.map((s) => `- ${s}`), "");
  for (const s of guide.sections) out.push(...sectionLines(s));
  if (guide.notOrdered.length > 0) {
    out.push(
      "## Not placed in the order",
      "",
      "Take these with the last checkpoint, in any order that stays connected.",
      "",
    );
    out.push(...nodeList(guide.notOrdered), "");
  }
  return `${out.join("\n").replace(/\n+$/, "")}\n`;
}
