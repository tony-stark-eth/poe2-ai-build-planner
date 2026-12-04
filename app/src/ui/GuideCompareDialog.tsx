import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { session } from "../engine/app-session";
import type { GuideComparison } from "../engine/session";
import { GEAR_TIER_CHOICES } from "./gear-tiers";
import { compareView, guideSide, screenSide } from "./guide-compare-view";
import { build as buildState, graph } from "./state";

/** Whether the dialog "Compare with a guide" is open. */
export const guideCompareOpen = signal(false);

/** The sentence of a failure that has none of its own. */
const FAILED = "The guide's build could not be calculated.";

export function GuideCompareDialog() {
  const open = guideCompareOpen.value;
  const dialog = useRef<HTMLDialogElement>(null);
  const [text, setText] = useState("");
  const [working, setWorking] = useState(false);
  const [refused, setRefused] = useState("");
  const [shown, setShown] = useState<GuideComparison | null>(null);
  // the answer of a run that was started before the dialog was closed is dropped
  const run = useRef(0);
  const stats = session.stats.value;
  const state = buildState.value;
  const g = graph.value;
  const gear = session.assumedGear.value;

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  // closing forgets everything: the footer says that nothing of the guide is kept
  useEffect(() => {
    if (open) return;
    run.current++;
    setText("");
    setRefused("");
    setShown(null);
    setWorking(false);
  }, [open]);

  const close = () => {
    guideCompareOpen.value = false;
  };

  const compare = async () => {
    if (working) return;
    const mine = ++run.current;
    setRefused("");
    setShown(null);
    setWorking(true);
    try {
      const answer = await session.compareGuide(text);
      if (run.current === mine) setShown(answer);
    } catch (e) {
      if (run.current !== mine) return;
      const message = e instanceof Error ? e.message.split("\n")[0] : "";
      setRefused(message && message.length < 400 ? message : FAILED);
    } finally {
      if (run.current === mine) setWorking(false);
    }
  };

  const view =
    shown !== null && stats !== null && state !== null && g !== null
      ? compareView({
          mine: screenSide(g, state, session.skillGroups.value, session.mainSkill.value, stats),
          guide: guideSide(shown.build),
          assumed: gear
            ? { tierLabel: GEAR_TIER_CHOICES.find((c) => c.tier === gear.tier)?.label ?? gear.tier }
            : null,
          trees: shown.trees,
        })
      : null;

  return (
    <dialog
      ref={dialog}
      class="import-dialog item-check-dialog guide-compare-dialog"
      data-testid="compare-dialog"
      aria-labelledby="compare-title"
      onClose={close}
    >
      <h2 id="compare-title">Compare with a guide</h2>
      <p class="item-check-intro">
        Paste the Path of Building 2 code of a guide's build. The planner calculates it with the same engine
        and puts it next to your build. Your build stays as it is.
      </p>
      <label class="item-check-field">
        <span class="item-check-label">Guide's code</span>
        <textarea
          class="guide-compare-text"
          data-testid="compare-text"
          rows={4}
          spellcheck={false}
          placeholder="Paste the code here (Ctrl+V)"
          value={text}
          onInput={(e) => setText((e.currentTarget as HTMLTextAreaElement).value)}
        />
      </label>
      <p class="import-error" data-testid="compare-refused" role="alert">
        {refused}
      </p>
      <div class="dialog-buttons">
        <button type="button" data-testid="compare-run" disabled={working} onClick={() => void compare()}>
          {working ? "Calculating the guide's build…" : "Compare"}
        </button>
        <button type="button" class="secondary" data-testid="compare-close" onClick={close}>
          Close
        </button>
      </div>
      {view && (
        <div class="item-check-card guide-compare-result" data-testid="compare-result">
          <table class="guide-compare-table" data-testid="compare-table">
            <thead>
              <tr>
                <th scope="col" class="guide-compare-head">
                  <span class="sr-only">Value</span>
                </th>
                <th scope="col" class="guide-compare-head">
                  Your build
                </th>
                <th scope="col" class="guide-compare-head">
                  Guide
                </th>
              </tr>
            </thead>
            <tbody>
              {view.rows.map((r) => (
                <tr key={r.key} data-testid={`compare-row-${r.key}`}>
                  <th scope="row" class="guide-compare-label">
                    {r.label}
                  </th>
                  <td class="guide-compare-cell" data-testid={`compare-mine-${r.key}`}>
                    {r.mine}
                  </td>
                  <td class="guide-compare-cell" data-testid={`compare-guide-${r.key}`}>
                    {r.guide}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {view.notLikeForLike && (
            <p class="item-check-note" data-testid="compare-like">
              {view.notLikeForLike}
            </p>
          )}
          <p class="item-check-foot" data-testid="compare-footer">
            {view.footer}
          </p>
        </div>
      )}
    </dialog>
  );
}
