import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { session } from "../engine/app-session";
import type { Stats } from "../engine/protocol";
import { GEAR_TIER_CHOICES } from "./gear-tiers";
import { cardView, type ItemCheckCardView } from "./item-check-view";
import { playerLevelOfOpen } from "./player-level";

/** Whether the dialog "Check an item" is open. */
export const itemCheckOpen = signal(false);

const EMPTY = "Paste the text of an item first.";
const SUPERSEDED = "The build changed while the item was measured. Check the item again.";

/** A result and the numbers of the build it was calculated for: it is gone when those change. */
interface Shown {
  card: ItemCheckCardView;
  for: Stats | null;
}

function Card(props: { card: ItemCheckCardView }) {
  const { card } = props;
  return (
    <div class="item-check-card" data-testid="item-check-card">
      <h3 class="item-check-name" data-testid="item-check-name">
        {card.title}
      </h3>
      {card.base !== "" && <p class="item-check-base">{card.base}</p>}
      {card.blocks.map((b) => (
        <section
          class="item-check-block"
          key={b.key}
          data-testid={`item-check-block-${b.key}`}
          data-verdict={b.verdict}
        >
          <h4>{b.heading}</h4>
          <p class="item-check-verdict" data-testid="item-check-verdict">
            {b.verdictText}
          </p>
          <ul class="item-check-numbers">
            {b.numbers.map((n) => (
              <li key={n}>{n}</li>
            ))}
            {b.resistances.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
          {b.resistanceNote && <p class="item-check-note">{b.resistanceNote}</p>}
          {b.missing.length > 0 && (
            <ul class="item-check-missing">
              {b.missing.map((m) => (
                <li key={m}>{m}</li>
              ))}
            </ul>
          )}
          {b.grants && <p class="item-check-note">{b.grants}</p>}
          {b.notCalculated && (
            <div class="item-check-note">
              <p>{b.notCalculated.intro}</p>
              <ul>
                {b.notCalculated.lines.map((l) => (
                  <li key={l}>{l}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      ))}
      {card.footer.map((f) => (
        <p class="item-check-foot" key={f}>
          {f}
        </p>
      ))}
    </div>
  );
}

export function ItemCheckDialog() {
  const open = itemCheckOpen.value;
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [working, setWorking] = useState(false);
  const [refused, setRefused] = useState("");
  const [shown, setShown] = useState<Shown | null>(null);
  const stats = session.stats.value;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  const current = shown !== null && shown.for === stats ? shown.card : null;

  const run = async () => {
    if (working) return;
    setRefused("");
    setShown(null);
    if (text.trim() === "") {
      setRefused(EMPTY);
      return;
    }
    const level = playerLevelOfOpen.peek();
    const asked = session.stats.peek();
    setWorking(true);
    try {
      const outcome = await session.checkItem(text);
      if (outcome.status !== "ok") {
        setRefused(SUPERSEDED);
        return;
      }
      const gear = session.assumedGear.peek();
      const label = gear ? (GEAR_TIER_CHOICES.find((c) => c.tier === gear.tier)?.label ?? gear.tier) : null;
      setShown({
        for: asked,
        card: cardView({
          check: outcome.value,
          playerLevel: level !== null && Number.isInteger(level) && level >= 2 && level <= 100 ? level : null,
          assumed: gear && label ? { level: gear.level, tierLabel: label } : null,
        }),
      });
    } catch (e) {
      const message = e instanceof Error ? e.message.split("\n")[0] : "";
      setRefused(message && message.length < 300 ? message : "The item could not be checked.");
    } finally {
      setWorking(false);
    }
  };

  return (
    <dialog
      ref={dialog}
      class="import-dialog item-check-dialog"
      data-testid="item-check-dialog"
      aria-labelledby="item-check-title"
      onClose={() => {
        itemCheckOpen.value = false;
      }}
    >
      <h2 id="item-check-title">Check an item</h2>
      <p class="item-check-intro">In the game, hover over an item and press Ctrl+C. Then paste it here.</p>
      <label class="item-check-field">
        <span class="item-check-label">Item text</span>
        <textarea
          data-testid="item-check-text"
          rows={8}
          spellcheck={false}
          placeholder="Paste the item here (Ctrl+V)"
          value={text}
          onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)}
        />
      </label>
      <p class="import-error" data-testid="item-check-refused" role="alert">
        {refused}
      </p>
      {/* The buttons stay next to the field: a card with two places is longer than a phone screen. */}
      <div class="dialog-buttons">
        <button type="button" data-testid="item-check-run" disabled={working} onClick={() => void run()}>
          {working ? "Checking the item…" : "Check"}
        </button>
        <button
          type="button"
          class="secondary"
          data-testid="item-check-close"
          onClick={() => {
            itemCheckOpen.value = false;
          }}
        >
          Close
        </button>
      </div>
      {current && <Card card={current} />}
    </dialog>
  );
}
