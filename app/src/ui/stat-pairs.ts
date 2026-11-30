import { shownStat } from "../engine/figure";
import type { StatKey, Stats } from "../engine/protocol";

/** From this change in per cent on, a row shows its two values and no per cent. */
const MAX_SHOWN_PERCENT = 1000;

const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

/** The numbers in the order they are shown. DPS first (on a phone the skill and the DPS stay in view). */
export const PAIRS: ReadonlyArray<{ key: StatKey; label: string; unit?: string; onlyAboveZero?: boolean }> = [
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

/** A value of the engine for display: thousands separators, no decimals; a dash where PoB2 gave none. */
export function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined || !Number.isFinite(value) ? "-" : number.format(value);
}

export interface ChangedRow {
  key: StatKey;
  label: string;
  before: string;
  after: string;
  /** Change in per cent of the old value, like `+3.2 %`; null when the old value is missing, not above zero, or the change is 1,000 % or more. */
  change: string | null;
  direction: "gain" | "loss" | "same";
}

/** The rows of the stats bar whose shown value differs, DPS and EHP first. */
export function changedRows(before: Stats, after: Stats): ChangedRow[] {
  const rows: ChangedRow[] = [];
  for (const pair of PAIRS) {
    const was = shownStat(before, pair.key);
    const now = shownStat(after, pair.key);
    const unit = pair.unit ?? "";
    const text = (v: number | null) => (v === null ? "-" : `${formatNumber(v)}${unit}`);
    if (text(was) === text(now)) continue;
    let change: string | null = null;
    let direction: ChangedRow["direction"] = "same";
    if (was !== null && now !== null) {
      direction = now > was ? "gain" : now < was ? "loss" : "same";
      if (was > 0) {
        const percent = ((now - was) / was) * 100;
        // a change of 1,000 % or more says nothing the two values do not say better (Life 1 to 1,536)
        if (Math.abs(percent) < MAX_SHOWN_PERCENT)
          change = `${percent >= 0 ? "+" : "-"}${Math.abs(percent).toFixed(1)} %`;
      }
    }
    rows.push({ key: pair.key, label: pair.label, before: text(was), after: text(now), change, direction });
  }
  const first = (r: ChangedRow) => (r.key === "TotalDPS" || r.key === "TotalEHP" ? 0 : 1);
  return rows.sort((a, b) => first(a) - first(b));
}
