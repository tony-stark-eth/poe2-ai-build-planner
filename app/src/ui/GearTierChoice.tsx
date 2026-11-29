import type { GearTier } from "../engine/protocol";
import { GEAR_TIER_CHOICES } from "./gear-tiers";

/** The three gear tiers as a group of radio buttons; `lines` shows the plain line under each name. */
export function GearTierChoice(props: {
  value: GearTier;
  onChange: (tier: GearTier) => void;
  testid: string;
  disabled?: boolean;
  lines?: boolean;
}) {
  return (
    <div class="gear-tier-choice" role="radiogroup" aria-label="Gear" data-testid={props.testid}>
      {GEAR_TIER_CHOICES.map((c) => (
        <label
          key={c.tier}
          class="gear-tier-option"
          data-checked={props.value === c.tier}
          data-disabled={props.disabled === true}
          title={c.line}
        >
          <input
            type="radio"
            class="gear-tier-input"
            name={props.testid}
            value={c.tier}
            data-testid={`${props.testid}-${c.tier}`}
            checked={props.value === c.tier}
            disabled={props.disabled}
            onChange={() => props.onChange(c.tier)}
          />
          <span class="gear-tier-name">{c.label}</span>
          {props.lines && <span class="gear-tier-line">{c.line}</span>}
        </label>
      ))}
    </div>
  );
}
