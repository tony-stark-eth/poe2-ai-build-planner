import { useEffect, useRef, useState } from "preact/hooks";
import { guideSession, optimise, rankSession } from "../engine/app-session";
import type { GuideState } from "../engine/guide-session";
import { guideBlocks } from "../guide/blocks";
import { guidePdf } from "../guide/pdf";
import { browserBytesWays, saveBytesFile } from "./game-file";
import { guideProgressText } from "./guide-progress";
import { closeGuide, type GuidePart, guideFileName, guideOpen, layoutGuide } from "./guide-view";

const PDF_FAILED = "The PDF could not be saved. Use Copy as text instead.";

function Parts(props: { parts: readonly GuidePart[] }) {
  return (
    <>
      {props.parts.map((part, i) => {
        if (part.kind === "h3") return <h4 key={i}>{part.text}</h4>;
        if (part.kind === "paragraph")
          return (
            <p key={i} class="guide-para">
              {part.text}
            </p>
          );
        return (
          <ul key={i} class="guide-list">
            {part.items.map((item, j) => (
              <li key={j} class={item.depth === 1 ? "guide-item deep" : "guide-item"}>
                <span class="guide-marker">{item.marker === "-" ? "\u2022" : item.marker}</span>
                <span class="guide-item-text">{item.text}</span>
              </li>
            ))}
          </ul>
        );
      })}
    </>
  );
}

function Ready(props: { state: Extract<GuideState, { kind: "ready" }>; stale: boolean }) {
  const { guide, text } = props.state;
  const layout = layoutGuide(guideBlocks(guide));
  const [copied, setCopied] = useState(false);
  const [pdfNote, setPdfNote] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setPdfNote("The text could not be copied.");
    }
  };
  const savePdf = async () => {
    setPdfNote("");
    try {
      const { bytes } = guidePdf(guide);
      const outcome = await saveBytesFile(
        {
          bytes,
          fileName: guideFileName(guide.header.className, guide.header.skill?.name ?? null),
          mime: "application/pdf",
          filterName: "PDF",
          extension: "pdf",
        },
        browserBytesWays(),
      );
      setPdfNote(outcome === "saved" ? "Saved" : outcome === "failed" ? PDF_FAILED : "");
    } catch {
      setPdfNote(PDF_FAILED);
    }
  };

  return (
    <>
      <div class="guide-fixed">
        {props.stale && (
          <div class="guide-stale" role="status" data-testid="guide-stale">
            <span>The build changed since this guide was made.</span>
            <button type="button" data-testid="guide-again" onClick={() => void guideSession.makeGuideNow()}>
              Make again
            </button>
          </div>
        )}
        <div class="guide-actions">
          <button type="button" class="secondary" data-testid="guide-copy" onClick={() => void copy()}>
            {copied ? "Copied" : "Copy as text"}
          </button>
          <button type="button" class="secondary" data-testid="guide-pdf" onClick={() => void savePdf()}>
            Save as PDF
          </button>
          {pdfNote !== "" && (
            <span class="guide-note" role="status" data-testid="guide-pdf-note">
              {pdfNote}
            </span>
          )}
        </div>
      </div>
      <div class="guide-scroll" data-testid="guide-body">
        <h3 class="guide-title" data-testid="guide-title">
          {layout.title}
        </h3>
        {layout.sections.map((section, i) => (
          <details key={section.heading} class="guide-section" data-testid="guide-section" open={i === 0}>
            <summary>{section.heading}</summary>
            <Parts parts={section.parts} />
          </details>
        ))}
        {layout.about.length > 0 && (
          <details class="guide-section guide-about" data-testid="guide-about">
            <summary>About this guide</summary>
            <Parts parts={layout.about} />
          </details>
        )}
      </div>
    </>
  );
}

function Body() {
  const state = guideSession.guide.value;
  const stale = guideSession.guideStale.value;
  const optimising = optimise.phase.value === "running" || rankSession.running.value;
  const again = () => {
    guideSession.forgetOutcome();
    void guideSession.makeGuideNow();
  };
  switch (state.kind) {
    case "idle":
      return (
        <div class="guide-scroll">
          <p data-testid="guide-intro">
            A step-by-step plan from level 1 to your build's level: which passive nodes to take in which
            order, and how your character stands after each act. Takes about a minute.
          </p>
          {optimising && (
            <p class="guide-note" role="status" data-testid="guide-blocked">
              A long calculation (Optimise or a skill ranking) is running. Make the guide when it has
              finished.
            </p>
          )}
          <div class="dialog-buttons">
            <button
              type="button"
              data-testid="guide-make"
              disabled={optimising}
              onClick={() => void guideSession.makeGuideNow()}
            >
              Make guide
            </button>
          </div>
        </div>
      );
    case "running":
      return (
        <div class="guide-scroll">
          <progress
            class="guide-progress"
            data-testid="guide-progress"
            aria-label="Making the guide"
            max={state.phase === "checkpoints" && state.total > 0 ? state.total : undefined}
            value={
              state.phase === "checkpoints" && state.total > 0 ? Math.min(state.done, state.total) : undefined
            }
          />
          <p role="status" data-testid="guide-progress-text">
            {guideProgressText(state)}
          </p>
          <div class="dialog-buttons">
            <button
              type="button"
              class="secondary"
              data-testid="guide-cancel"
              onClick={() => guideSession.cancelGuide()}
            >
              Cancel
            </button>
          </div>
        </div>
      );
    case "ready":
      return <Ready state={state} stale={stale} />;
    case "superseded":
      return (
        <div class="guide-scroll">
          <p role="status" data-testid="guide-superseded">
            The build changed while the guide was made.
          </p>
          <div class="dialog-buttons">
            <button type="button" data-testid="guide-retry" onClick={again}>
              Make guide
            </button>
          </div>
        </div>
      );
    case "failed":
      return (
        <div class="guide-scroll">
          <p class="import-error" role="alert" data-testid="guide-failed">
            {state.message}
          </p>
          <div class="dialog-buttons">
            <button type="button" data-testid="guide-retry" onClick={again}>
              Try again
            </button>
          </div>
        </div>
      );
  }
}

export function GuideDialog() {
  const open = guideOpen.value;
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  return (
    <dialog
      ref={dialog}
      class="import-dialog guide-dialog"
      data-testid="guide-dialog"
      aria-labelledby="guide-heading"
      onClose={closeGuide}
    >
      {open && (
        <>
          <div class="guide-head">
            <h2 id="guide-heading">Leveling guide</h2>
            <button
              type="button"
              class="secondary guide-close"
              data-testid="guide-close"
              aria-label="Close"
              onClick={closeGuide}
            >
              {"×"}
            </button>
          </div>
          <Body />
        </>
      )}
    </dialog>
  );
}
