import { useEffect, useRef } from "preact/hooks";
import type { GearTier } from "../engine/protocol";
import type { AssumedGearPlan } from "../engine/session";
import { gearViewOf } from "./gear-view";

/** The assumed gear of the build on screen: per slot the piece, what it requires and each stat with its tier. */
export function GearDialog(props: {
  tier: GearTier;
  plan: AssumedGearPlan;
  open: boolean;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (props.open && !el.open) el.showModal();
    else if (!props.open && el.open) el.close();
  }, [props.open]);
  const view = gearViewOf(props.tier, props.plan);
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
        {view.slots.map((slot) => (
          <section key={slot.slot} class="gear-view-slot" data-testid="gear-view-slot" data-slot={slot.slot}>
            <h3>
              {slot.slot}: <span>{slot.base}</span>
            </h3>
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
