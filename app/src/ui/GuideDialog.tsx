import { Fragment } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import { guideSession, optimise, rankSession, uniqueSession } from "../engine/app-session";
import type { GuideState } from "../engine/guide-session";
import {
  GEAR_HEADING,
  type GroupBlock,
  guideBlocks,
  HERE_MARK,
  HOW_TO_PLAY_HEADING,
  isMarkingLevel,
  MAX_PLAYER_LEVEL,
  NEW_MARK,
  NO_SUPPORTS_TEXT,
  WHERE_HEADING,
  whereYouAre,
} from "../guide/blocks";
import { GEAR_HOW_HEADING } from "../guide/gear";
import type { Guide } from "../guide/guide";
import { guidePdf } from "../guide/pdf";
import { reachGroups, reachLevels } from "../guide/reach";
import { guideText } from "../guide/text";
import { GUIDE_WAIT_SENTENCE } from "../guide/wait";
import { browserBytesWays, saveBytesFile } from "./game-file";
import { guideProgressText } from "./guide-progress";
import { enterStepView } from "./guide-step-control";
import { hasNodes } from "./guide-step-view";
import {
  closeGuide,
  currentFindings,
  type GuidePart,
  guideFileName,
  guideFocusStep,
  guideOpen,
  layoutGuide,
  showsUniquesProgress,
  stepSectionIndexes,
  uniquesProgressText,
} from "./guide-view";
import { openEntryId, playerLevelOfOpen, storePlayerLevel } from "./player-level";
import { laterLines } from "./where-view";

const PDF_FAILED = "The PDF could not be saved. Use Copy as text instead.";

/** The lists of a step that are folded until the player asks for them: the first screen of a step is nodes, gems and gear. */
const FOLDED_HEADINGS: readonly string[] = ["Numbers", "Quest rewards", GEAR_HOW_HEADING];

/** The line that opens a step's ascendancy nodes: they are folded too, under the name the player knows. */
const ASCENDANCY_LINE = "Ascendancy:";
const ASCENDANCY_FOLD = "Ascendancy points";

const isAscendancyLine = (part: GuidePart): boolean =>
  part.kind === "paragraph" && part.text === ASCENDANCY_LINE;
const isFolded = (part: GuidePart): boolean =>
  (part.kind === "h3" && FOLDED_HEADINGS.includes(part.text)) || isAscendancyLine(part);
const foldName = (part: GuidePart): string =>
  isAscendancyLine(part) ? ASCENDANCY_FOLD : (part as { text: string }).text;

/** A socket group as a card: the skill, what it is for, and its Support Gems as the player sockets them. No game icons. */
function GroupCard(props: { group: GroupBlock }) {
  const g = props.group;
  return (
    <div
      class="guide-group"
      data-testid="guide-group"
      data-skill={g.text}
      data-role={g.role.replace(/:.*$/, "")}
    >
      <p class="guide-group-head">
        <strong class="guide-group-skill">{g.text}</strong>
        <span class="guide-group-role">{g.role}</span>
        {g.isNew && <span class="guide-new">{NEW_MARK}</span>}
      </p>
      {g.supports !== undefined &&
        (g.supports.length === 0 ? (
          <p class="guide-group-none">{NO_SUPPORTS_TEXT}</p>
        ) : (
          <ul class="guide-group-gems">
            {g.supports.map((gem, j) => (
              <li key={j} data-testid="guide-group-gem">
                <span class="guide-group-gem-name">{gem.name}</span>
                <span class="guide-group-gem-tier">tier {gem.tier}</span>
                {gem.isNew && <span class="guide-new">{NEW_MARK}</span>}
                {gem.note !== undefined && (
                  <span class="guide-group-gem-note" data-testid="guide-group-gem-note">
                    {gem.note}
                  </span>
                )}
              </li>
            ))}
          </ul>
        ))}
    </div>
  );
}

function Parts(props: { parts: readonly GuidePart[]; fold?: boolean }) {
  if (props.fold) {
    // a folded heading takes the parts up to the next sub-heading; the text is the same, only closed
    const out: preact.ComponentChildren[] = [];
    const parts = props.parts;
    let i = 0;
    while (i < parts.length) {
      const first = parts[i] as GuidePart;
      let end = i + 1;
      if (isFolded(first)) {
        // a folded heading takes the parts up to the next sub-heading; the ascendancy line takes the lists after it
        if (isAscendancyLine(first))
          while (end < parts.length && (parts[end] as GuidePart).kind === "list") end++;
        else while (end < parts.length && (parts[end] as GuidePart).kind !== "h3") end++;
        out.push(
          <details class="guide-fold" data-testid="guide-fold" data-fold={foldName(first)} key={i}>
            <summary>{foldName(first)}</summary>
            <Parts parts={parts.slice(i + 1, end)} />
          </details>,
        );
      } else {
        while (end < parts.length && !isFolded(parts[end] as GuidePart)) end++;
        out.push(<Parts key={i} parts={parts.slice(i, end)} />);
      }
      i = end;
    }
    return <>{out}</>;
  }
  return (
    <>
      {props.parts.map((part, i) => {
        if (part.kind === "group") return <GroupCard key={i} group={part.group} />;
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
                <span class={/^\d+\.$/.test(item.marker) ? "guide-marker num" : "guide-marker"}>
                  {item.marker === "-" ? "\u2022" : item.marker.replace(/\.$/, "")}
                </span>
                <span class="guide-item-text">{item.text}</span>
              </li>
            ))}
          </ul>
        );
      })}
    </>
  );
}

/**
 * Where the player stands, as one card above the steps: the level and how many of the step's nodes the level's points reach.
 * Facts of "Where you are" (`whereYouAre`), worded for the screen; the guide's own text and PDF keep their wording.
 */
function WhereCard(props: {
  guide: Guide;
  level: number | null;
  step: number;
  steps: number;
  show: boolean;
}) {
  const w = props.level === null ? null : whereYouAre(props.guide, props.level);
  if (w === null) return null;
  const nodes = (word: string, p: { taken: number; of: number }) =>
    p.of === 0
      ? ""
      : p.taken === 0
        ? `none of this step's ${p.of} ${word} ${p.of === 1 ? "node" : "nodes"}`
        : p.taken >= p.of
          ? `all ${p.of} ${word} ${p.of === 1 ? "node" : "nodes"} of this step`
          : `the first ${p.taken} of this step's ${p.of} ${word} ${p.of === 1 ? "node" : "nodes"}`;
  const at = w.have.atLevel;
  const parts = at
    ? [nodes("passive", at.passive), nodes("ascendancy", at.ascendancy)].filter((x) => x !== "")
    : [];
  const reach = reachLevels(props.guide, props.level);
  const buildLevel = props.guide.pointsByLevel?.length ?? 0;
  const later = reach
    ? [
        ...laterLines(reachGroups(reach.passive), "passive", buildLevel),
        ...laterLines(reachGroups(reach.ascendancy), "ascendancy", buildLevel),
      ]
    : [];
  return (
    <div class="guide-where" data-testid="guide-where-card">
      <p class="guide-where-sentence">
        <strong>{`You are at level ${w.level}.`}</strong>
        {parts.length > 0 && ` You can take ${parts.join(" and ")} now.`}
        {w.aboveBuild && " Your level is above the build's level, so the last step applies."}
        {props.step >= 0 && props.steps > 0 && (
          <span class="guide-where-step">{`This is step ${props.step + 1} of ${props.steps}.`}</span>
        )}
      </p>
      {later.length > 0 && (
        <div class="guide-where-later-box">
          <p class="guide-where-step">Still ahead in this step:</p>
          <ul class="guide-where-later" data-testid="guide-where-later">
            {later.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {props.show && <ShowOnTree step={props.step} />}
    </div>
  );
}

/** What the card says already: the level line and how far the level's points reach; the section's other lines stay. */
const CARD_PROGRESS = /^(The first \d+ of|None of|All of) this step's /;

function withoutCardFacts(parts: readonly GuidePart[]): GuidePart[] {
  const out: GuidePart[] = [];
  for (const part of parts) {
    if (part.kind === "paragraph" && part.text.startsWith("You are level ")) continue;
    if (part.kind === "list") {
      const items = part.items.filter((item) => !CARD_PROGRESS.test(item.text));
      if (items.length === 0) continue;
      out.push({ ...part, items });
      continue;
    }
    out.push(part);
  }
  return out;
}

/** The button of a step: the guide closes and the tree shows the step. A view matter; no word of the guide's text. */
function ShowOnTree(props: { step: number }) {
  return (
    <p class="guide-show">
      <button
        type="button"
        class="secondary"
        data-testid="guide-step-show"
        data-step={props.step}
        onClick={() => enterStepView(props.step)}
      >
        Show on the tree
      </button>
    </p>
  );
}

const isLevelInRange = (value: string): boolean => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= MAX_PLAYER_LEVEL;
};

function Ready(props: { state: Extract<GuideState, { kind: "ready" }>; stale: boolean }) {
  const { guide, text } = props.state;
  const kept = playerLevelOfOpen.value;
  const level = isMarkingLevel(kept) ? kept : null;
  const [typed, setTyped] = useState(kept === null ? "" : String(kept));
  // the unique items measured for this build are a display input, like the level: found, they add a block
  const measured = uniqueSession.state.value;
  const uniqueStale = uniqueSession.stale.value;
  const findings = currentFindings(measured, uniqueStale, props.stale);
  const options = { playerLevel: level, ...(findings && { uniques: findings }) };
  const layout = layoutGuide(guideBlocks(guide, options));
  const measuring = measured.kind === "running" ? measured : null;
  // the status line stands where the block will be: after "Gear", else before "How to play", else after the last step
  const gearAt = layout.sections.findIndex((x) => x.heading === GEAR_HEADING);
  const howAt = layout.sections.findIndex((x) => x.heading === HOW_TO_PLAY_HEADING);
  const progressAt = gearAt >= 0 ? gearAt + 1 : howAt >= 0 ? howAt : layout.sections.length;
  // only while a count above 0 runs: before that there is nothing to say, and a finished guide never carries the line
  const progressLine = measuring !== null && showsUniquesProgress(measuring.total) && (
    <p class="guide-note" role="status" data-testid="guide-uniques-progress">
      {uniquesProgressText(measuring.done, measuring.total, measuring.phase)}
    </p>
  );
  // a ready guide that is not stale starts the job; "busy" or a refusal does nothing, and a failed run is not started again
  const needsStart =
    !props.stale &&
    (measured.kind === "idle" ||
      measured.kind === "superseded" ||
      (measured.kind === "ready" && uniqueStale));
  useEffect(() => {
    if (!needsStart) return;
    if (measured.kind === "superseded") uniqueSession.forgetOutcome();
    void uniqueSession.start();
  }, [needsStart]);
  const hereHeading = layout.sections.find((x) => x.heading.endsWith(HERE_MARK))?.heading ?? null;
  // which layout section is which step of the guide, and the step the dialog was opened at (from the step view)
  const stepAt = stepSectionIndexes(guide.sections, layout);
  const stepOfSection = (i: number): number => stepAt?.indexOf(i) ?? -1;
  const focus = guideFocusStep.value;
  const focusHeading =
    focus !== null && stepAt?.[focus] !== undefined
      ? (layout.sections[stepAt[focus] as number]?.heading ?? null)
      : null;
  const hereStep =
    hereHeading === null ? -1 : stepOfSection(layout.sections.findIndex((x) => x.heading === hereHeading));
  const showButton = (step: number) =>
    step >= 0 && guide.sections[step] !== undefined && hasNodes(guide.sections[step]) && !props.stale;
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hereHeading === null) return;
    scroller.current?.querySelector("[data-here]")?.scrollIntoView?.({ block: "start" });
  }, [hereHeading]);
  useEffect(() => {
    if (focusHeading === null) return;
    scroller.current?.querySelector("[data-focus]")?.scrollIntoView?.({ block: "start" });
  }, [focusHeading]);
  const changeLevel = (value: string) => {
    setTyped(value);
    const id = openEntryId.peek();
    if (id === null) return;
    if (value.trim() === "") void storePlayerLevel(id, null);
    else {
      if (isLevelInRange(value)) void storePlayerLevel(id, Number(value));
    }
  };
  // the step the bar names: the one the dialog opened at, then the one the player moved to or opened
  const [cur, setCur] = useState(() => (focus !== null ? focus : Math.max(hereStep, 0)));
  const steps = stepAt ? stepAt.length : 0;
  const goStep = (to: number) => {
    const el = scroller.current;
    if (!el || to < 0 || to >= steps) return;
    const all = el.querySelectorAll<HTMLDetailsElement>("details.guide-section[data-step]");
    for (const d of all) if (d.open && d.dataset.step !== String(to)) d.open = false;
    const target = el.querySelector<HTMLDetailsElement>(`details.guide-section[data-step="${to}"]`);
    if (target) {
      target.open = true;
      target.scrollIntoView?.({ block: "start" });
    }
    setCur(to);
  };
  const [copied, setCopied] = useState(false);
  const [pdfNote, setPdfNote] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(
        level === null && findings === null ? text : guideText(guide, options),
      );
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
      const { bytes } = guidePdf(guide, options);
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
        <label class="guide-level">
          <span>Your level</span>
          <input
            class="guide-level-input"
            type="number"
            inputMode="numeric"
            min={1}
            max={MAX_PLAYER_LEVEL}
            step={1}
            data-testid="guide-player-level"
            value={typed}
            onInput={(e) => changeLevel((e.currentTarget as HTMLInputElement).value)}
            onBlur={() => {
              // a value the dialog did not take is not in force: show the level that is
              if (typed.trim() !== "" && !isLevelInRange(typed)) setTyped(kept === null ? "" : String(kept));
            }}
          />
        </label>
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
      <div class="guide-scroll" data-testid="guide-body" ref={scroller}>
        {steps > 0 && (
          <div class="guide-stepbar" data-testid="guide-stepbar" data-step={cur}>
            <button
              type="button"
              class="secondary"
              data-testid="guide-bar-prev"
              aria-label="Previous step"
              disabled={cur <= 0}
              onClick={() => goStep(cur - 1)}
            >
              {"‹"}
            </button>
            <span class="guide-stepbar-text">
              <strong data-testid="guide-bar-name">{guide.sections[cur]?.label}</strong>
              <span class="guide-stepbar-count">
                Step {cur + 1} of {steps}
              </span>
            </span>
            <button
              type="button"
              class="secondary"
              data-testid="guide-bar-next"
              aria-label="Next step"
              disabled={cur >= steps - 1}
              onClick={() => goStep(cur + 1)}
            >
              {"›"}
            </button>
          </div>
        )}
        <h3 class="guide-title" data-testid="guide-title">
          {layout.title}
        </h3>
        {layout.sections.map((section, i) => (
          <Fragment key={section.heading}>
            {i === progressAt && progressLine}
            <details
              class="guide-section"
              data-testid="guide-section"
              data-here={section.heading === hereHeading ? "true" : undefined}
              data-focus={section.heading === focusHeading ? "true" : undefined}
              data-step={stepOfSection(i) >= 0 ? stepOfSection(i) : undefined}
              onToggle={(e) => {
                const d = e.currentTarget as HTMLDetailsElement;
                const step = stepOfSection(i);
                if (d.open && step >= 0) setCur(step);
              }}
              open={
                focusHeading !== null
                  ? section.heading === focusHeading
                  : hereHeading === null
                    ? i === 0
                    : section.heading === WHERE_HEADING || section.heading === hereHeading
              }
            >
              <summary>{section.heading}</summary>
              {showButton(stepOfSection(i)) && <ShowOnTree step={stepOfSection(i)} />}
              {section.heading === WHERE_HEADING && (
                <WhereCard
                  guide={guide}
                  level={level}
                  step={hereStep}
                  steps={steps}
                  show={showButton(hereStep)}
                />
              )}
              <Parts
                parts={
                  section.heading === WHERE_HEADING && level !== null && whereYouAre(guide, level) !== null
                    ? withoutCardFacts(section.parts)
                    : section.parts
                }
                fold
              />
            </details>
          </Fragment>
        ))}
        {progressAt === layout.sections.length && progressLine}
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
            order, and how your character stands after each act. {GUIDE_WAIT_SENTENCE}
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
          <p class="guide-making">
            <strong>Making the guide</strong>
          </p>
          <progress
            class="guide-progress"
            data-testid="guide-progress"
            aria-label="Making the guide"
            max={state.phase !== "order" && state.total > 0 ? state.total : undefined}
            value={state.phase !== "order" && state.total > 0 ? Math.min(state.done, state.total) : undefined}
          />
          <p role="status" data-testid="guide-progress-text">
            {guideProgressText(state)}
          </p>
          <p class="guide-note" data-testid="guide-wait-note">
            {GUIDE_WAIT_SENTENCE}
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
      // keyed by the open entry: the level field is seeded once, so another build must mount it again
      return <Ready key={openEntryId.value ?? ""} state={state} stale={stale} />;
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
          <p class="guide-failed" role="alert" data-testid="guide-failed">
            <strong>The guide could not be made</strong>
            <span>{state.message}</span>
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
