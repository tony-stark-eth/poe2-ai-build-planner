import { useEffect, useRef } from "preact/hooks";
import { session } from "../engine/app-session";
import type { GearTier, WearSlot, WornUnique } from "../engine/protocol";
import type { AssumedGearPlan } from "../engine/session";
import { GEAR_HOW_HEADING } from "../guide/gear";
import { GEAR_BUSY_TEXT } from "./gear-tiers";
import { gearViewOf } from "./gear-view";
import { stepFraction, stepText } from "./progress-text";
import { NotCalculated, UniqueItems } from "./UniqueItems";

/** The assumed gear of the build on screen: per slot the piece, what it requires and each stat with its tier. */
export function GearDialog(props: {
  tier: GearTier;
  plan: AssumedGearPlan;
  /** What the engine said of the unique items the build wears. */
  worn?: readonly WornUnique[];
  open: boolean;
  onClose: () => void;
  /** Wears a unique item in a place, or takes it off (null); resolves when the fit has ended. */
  onWear: (slot: WearSlot, name: string | null) => void;
  /** The sentence of a refused wear; empty when there is none. */
  wearError: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (props.open && !el.open) el.showModal();
    else if (!props.open && el.open) el.close();
  }, [props.open]);
  const view = gearViewOf(props.tier, props.plan, props.worn ?? [], session.penaltyLabel.value);
  const fitting = session.fitting.value;
  const step = session.step.value;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the Close button and Escape (native to the dialog) are the keyboard ways
    <dialog
      ref={dialog}
      class="gear-dialog"
      data-testid="gear-view"
      aria-labelledby="gear-view-title"
      onClose={props.onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose();
      }}
    >
      <div class="gear-view-head">
        <h2 id="gear-view-title">Assumed gear</h2>
        <button type="button" class="gear-view-close" data-testid="gear-view-close" onClick={props.onClose}>
          Close
        </button>
      </div>
      <div class="gear-view-body" data-testid="gear-view-body">
        <p class="gear-view-intro" data-testid="gear-view-intro">
          {view.intro}
        </p>
        <details class="gear-view-how" data-testid="gear-view-how">
          <summary>{GEAR_HOW_HEADING}</summary>
          <p>{view.how}</p>
        </details>
        {fitting && (
          <div class="gear-view-busy" role="status" data-testid="gear-view-busy">
            <progress
              class="unique-progress"
              aria-label="Choosing gear and gems"
              max={1}
              value={step ? stepFraction(step) : undefined}
            />
            <p data-testid="gear-view-busy-text">{step ? stepText(step) : GEAR_BUSY_TEXT}</p>
          </div>
        )}
        {props.wearError !== "" && (
          <p class="gear-tier-error" role="alert" data-testid="gear-view-error">
            {props.wearError}
          </p>
        )}
        {/* before the pieces: the list of pieces is long, and the section must be found without scrolling to its end */}
        <UniqueItems fitting={fitting} onWear={(slot, name) => props.onWear(slot, name)} />
        {view.slots.map((slot) => (
          <section key={slot.slot} class="gear-view-slot" data-testid="gear-view-slot" data-slot={slot.slot}>
            <h3>
              {slot.slot}: <span>{slot.unique ? slot.unique.name : slot.base}</span>
            </h3>
            {slot.unique && (
              <div class="unique-worn" data-testid="unique-worn">
                <p class="gear-view-requires" data-testid="unique-worn-label">
                  {slot.unique.label}
                  {slot.unique.base !== "" && ` · ${slot.unique.base}`}
                </p>
                <p class="gear-view-requires" data-testid="unique-worn-level">
                  {slot.unique.level}
                </p>
                {slot.unique.lacks !== null && <p class="unique-row-note">{slot.unique.lacks}</p>}
                {slot.unique.grants !== null && <p class="unique-row-note">{slot.unique.grants}</p>}
                {slot.unique.notCalculated && <NotCalculated value={slot.unique.notCalculated} />}
              </div>
            )}
            {slot.requires !== "" && (
              <p class="gear-view-requires" data-testid="gear-view-requires">
                {slot.requires}
              </p>
            )}
            {slot.runes !== "" && (
              <p class="gear-view-requires" data-testid="gear-view-runes">
                {slot.runes}
              </p>
            )}
            {(slot.unique || slot.pending) && (
              <button
                type="button"
                class="secondary unique-off"
                data-testid="unique-off"
                disabled={fitting}
                onClick={() => props.onWear(slot.slot as WearSlot, null)}
              >
                Take it off
              </button>
            )}
            {slot.pending && (
              <p class="gear-view-requires" data-testid="unique-pending">
                {`${slot.pending.name} is chosen for this place. ${slot.pending.level}.`}
              </p>
            )}
            <ul>
              {slot.stats.map((stat, i) => (
                <li key={i} data-testid="gear-view-stat">
                  <span class="gear-view-text">{stat.text}</span>
                  {" · "}
                  <span class="gear-view-tag">{stat.tag}</span>
                  {stat.tier !== "" && (
                    <>
                      {" · "}
                      <span class="gear-view-tier" data-testid="gear-view-tier">
                        {stat.tier}
                      </span>
                    </>
                  )}
                </li>
              ))}
            </ul>
          </section>
        ))}
        {view.resistances.length > 0 && (
          <section class="gear-view-slot" data-testid="gear-view-resistances">
            <h3>Resistances</h3>
            <ul>
              {view.resistances.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </dialog>
  );
}
