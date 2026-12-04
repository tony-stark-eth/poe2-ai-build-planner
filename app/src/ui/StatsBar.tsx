import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { freePassivePoints, optimise, optimiseAvailable, session } from "../engine/app-session";
import { bestRunning } from "../engine/best-state";
import { damageFigure, damageLabel, shownStat } from "../engine/figure";
import type { GearTier, StatKey, Stats, WearSlot, WornUnique } from "../engine/protocol";
import type { AssumedGearPlan } from "../engine/session";
import { extraPointsNote } from "../tree/rules";
import { GearDialog } from "./GearDialog";
import { GearTierChoice } from "./GearTierChoice";
import { guideCompareOpen } from "./GuideCompareDialog";
import { GEAR_BUSY_TEXT, GEAR_LABEL, gearLevelText, NOT_FITTED_TEXT } from "./gear-tiers";
import { endStepView } from "./guide-step-view";
import { openGuide } from "./guide-view";
import { HelperSkills } from "./HelperSkills";
import { itemCheckOpen } from "./ItemCheckDialog";
import { nextActionView } from "./next-action";
import { keystoneNames, oddValueNotes } from "./odd-values";
import { isPhone } from "./phone";
import { allNumbers, sheetOpen } from "./phone-fold";
import { startText, startTextWidth, stepText } from "./progress-text";
import { missingAttributes, requirementText } from "./requirements";
import { lowestResist, resistNote } from "./resist-view";
import { SupportGems } from "./SupportGems";
import { skillGroupName } from "./skill-name";
import { formatNumber, PAIRS } from "./stat-pairs";
import {
  build,
  chooseVersion,
  dataNoteText,
  engineOn,
  extraPoints,
  graph,
  numbersSource,
  points,
} from "./state";
import { TriggerSkill } from "./TriggerSkill";
import { exportTreeForGame, treeBuildHasNodes } from "./tree-game-export";
import { treeModeSentence } from "./tree-mode-text";
import { uncountedOpen } from "./UncountedSheet";
import { uncountedLabel } from "./uncounted";

/** One plain line under a figure on the phone's tiles; `tile` marks the four the sheet shows at its peek. */
function Pair(props: { stat: (typeof PAIRS)[number]; stats: Stats; tile?: boolean; note?: string }) {
  const v = shownStat(props.stats, props.stat.key);
  // The damage figure of a minion skill is one minion's: the label says so, in the same line.
  const isDamage = props.stat.key === "TotalDPS";
  const perMinion = isDamage && props.stats.DamageKind === "per minion";
  const overTime = isDamage && damageFigure(props.stats).overTime;
  return (
    <div
      class="counter stat"
      data-testid={`stat-${props.stat.key}`}
      data-kind={perMinion ? "per minion" : undefined}
      data-over-time={overTime ? "true" : undefined}
      data-tile={props.tile ? "true" : undefined}
    >
      <span class="counter-label" data-testid={`stat-${props.stat.key}-label`}>
        {isDamage ? damageLabel(props.stat.label, props.stats) : props.stat.label}
      </span>
      <span class="counter-value" data-testid={`stat-${props.stat.key}-value`}>
        {formatNumber(v)}
        {v === null ? "" : (props.stat.unit ?? "")}
      </span>
      {props.note && (
        <span class="counter-note" data-testid={`stat-${props.stat.key}-note`}>
          {props.note}
        </span>
      )}
    </div>
  );
}

/** The lowest of the four resistances, named by its element; a phone shows it among its four numbers (CSS shows it there only). */
function LowestResist(props: { stats: Stats }) {
  const lowest = lowestResist(props.stats);
  const note = lowest ? resistNote(props.stats, lowest.key, { atMax: true }) : undefined;
  return (
    <div class="counter stat low-res" data-testid="lowest-resist" data-tile="true">
      <span class="low-label" data-testid="lowest-resist-label">
        {lowest ? `${lowest.label} resistance` : "Lowest resistance"}
      </span>
      <span class="counter-value" data-testid="lowest-resist-value">
        {lowest ? `${formatNumber(lowest.value)}%` : "-"}
      </span>
      {note && (
        <span class="counter-note" data-testid="lowest-resist-note">
          {note}
        </span>
      )}
    </div>
  );
}

function ImportButton(props: { label: string; secondary?: boolean; onAfter?: () => void }) {
  return (
    <button
      type="button"
      class={props.secondary ? "secondary" : undefined}
      data-testid="import-open"
      onClick={() => {
        session.importOpen.value = true;
        props.onAfter?.();
      }}
    >
      {props.label}
    </button>
  );
}

/** Copy code, Export for the game, New build and Import; on a phone they are in the More sheet (`onDone` closes it). */
export function BuildActions(props: { onDone?: () => void }) {
  const done = props.onDone ?? (() => {});
  return (
    <>
      <button type="button" class="secondary" data-testid="copy-code" onClick={() => void session.copyCode()}>
        {session.copyState.value === "copied" ? "Copied" : "Copy code"}
      </button>
      <button
        type="button"
        class="secondary"
        data-testid="export-game"
        disabled={session.gameFileState.value === "working"}
        onClick={() => {
          void session.exportForGame();
          done();
        }}
      >
        Export for the game
      </button>
      <CheckItemButton onAfter={done} />
      <CompareGuideButton onAfter={done} />
      <NewBuildButton secondary onAfter={done} />
      <ImportButton label="Import" secondary onAfter={done} />
    </>
  );
}

/** Opens "Check an item": off while no build has numbers, while a build is made or fitted, and while Optimise or the best-build rule runs. */
function CheckItemButton(props: { onAfter?: () => void }) {
  const off =
    session.stats.value === null ||
    session.making.value ||
    session.fitting.value ||
    optimise.busy.value ||
    bestRunning.value;
  return (
    <button
      type="button"
      class="secondary"
      data-testid="item-check-open"
      disabled={off}
      onClick={() => {
        itemCheckOpen.value = true;
        props.onAfter?.();
      }}
    >
      Check an item
    </button>
  );
}

/** Opens "Compare with a guide": off under the same conditions as "Check an item". */
function CompareGuideButton(props: { onAfter?: () => void }) {
  const off =
    session.stats.value === null ||
    session.making.value ||
    session.fitting.value ||
    optimise.busy.value ||
    bestRunning.value;
  return (
    <button
      type="button"
      class="secondary"
      data-testid="compare-open"
      disabled={off}
      onClick={() => {
        guideCompareOpen.value = true;
        props.onAfter?.();
      }}
    >
      Compare with a guide
    </button>
  );
}

function NewBuildButton(props: { secondary?: boolean; onAfter?: () => void }) {
  return (
    <button
      type="button"
      class={props.secondary ? "secondary" : undefined}
      data-testid="newbuild-open"
      onClick={() => {
        session.newBuildOpen.value = true;
        props.onAfter?.();
      }}
    >
      New build
    </button>
  );
}

/** The gear the numbers of a made build assume, with the switch to another tier; the numbers follow the answer. */
function GearTierRow(props: {
  tier: GearTier;
  level: number;
  plan?: AssumedGearPlan;
  worn?: readonly WornUnique[];
}) {
  const [viewOpen, setViewOpen] = useState(false);
  const [error, setError] = useState("");
  const [asked, setAsked] = useState<GearTier | null>(null);
  const ready = session.engine.value.kind === "ready";
  const [wearing, setWearing] = useState(false);
  const [wearError, setWearError] = useState("");
  const busy = asked !== null || session.fitting.value;
  const wear = async (slot: WearSlot, name: string | null) => {
    if (busy || wearing) return;
    setWearError("");
    setWearing(true);
    const result = await session.setUnique(slot, name);
    setWearing(false);
    if (result.error) setWearError(result.error);
  };
  const chooseAgain = async () => {
    if (busy) return;
    setError("");
    const result = await session.fit();
    if (result.error) setError(result.error);
  };
  const choose = async (tier: GearTier) => {
    if (asked !== null || tier === props.tier) return;
    setError("");
    setAsked(tier);
    const result = await session.setGearTier(tier);
    setAsked(null);
    if (result.error) setError(result.error);
  };
  return (
    <div class="stats-notice gear-tier-row" data-testid="gear-note">
      <span class="gear-tier-label">{GEAR_LABEL}</span>
      <GearTierChoice
        value={asked ?? props.tier}
        onChange={(tier) => void choose(tier)}
        testid="gear-tier"
        disabled={!ready || busy}
      />
      {busy ? (
        <span class="gear-tier-level" role="status" data-testid="gear-tier-busy">
          {session.step.value ? stepText(session.step.value) : GEAR_BUSY_TEXT}
        </span>
      ) : (
        <span class="gear-tier-level" data-testid="gear-level">
          {gearLevelText(props.level)}
        </span>
      )}
      {session.notFitted.value && !busy && (
        <span class="gear-tier-stale" data-testid="gear-not-fitted">
          {NOT_FITTED_TEXT}
          <button
            type="button"
            class="secondary"
            data-testid="gear-choose-again"
            disabled={!ready}
            onClick={() => void chooseAgain()}
          >
            Choose again
          </button>
        </span>
      )}
      {props.plan && (
        <>
          <button
            type="button"
            class="secondary gear-view-open"
            data-testid="gear-view-open"
            disabled={busy}
            onClick={() => {
              endStepView();
              setViewOpen(true);
            }}
          >
            View
          </button>
          <GearDialog
            tier={props.tier}
            plan={props.plan}
            worn={props.worn}
            open={viewOpen && (!busy || wearing)}
            onClose={() => setViewOpen(false)}
            onWear={(slot, name) => void wear(slot, name)}
            wearError={wearError}
          />
        </>
      )}
      <SupportGems />
      <HelperSkills />
      <TriggerSkill />
      {error !== "" && (
        <span class="gear-tier-error" role="alert" data-testid="gear-tier-error">
          {error}
        </span>
      )}
    </div>
  );
}

/** What was done with the game file: where it went, or that it could not be made. */
function GameFileNotices() {
  const gameFile = session.gameFileState.value;
  return (
    <>
      {gameFile === "saved" && (
        <p class="stats-notice" role="status" data-testid="export-game-done">
          Saved. Put the file into Documents/My Games/Path of Exile 2/BuildPlanner, then open the build
          planner in the game.
        </p>
      )}
      {gameFile === "copied" && (
        <p class="stats-notice" role="status" data-testid="export-game-copied">
          The file could not be saved, so it is on your clipboard. Paste it into a text file named
          something.build in Documents/My Games/Path of Exile 2/BuildPlanner.
        </p>
      )}
      {gameFile === "failed" && (
        <p class="stats-notice" role="status" data-testid="export-game-failed">
          The file could not be made. Try again.
        </p>
      )}
    </>
  );
}

/** In tree mode (Path of Building does not know this tree yet) one sentence stands where the numbers would be. */
function TreeModeBar() {
  const other = numbersSource.value;
  return (
    <>
      <div class="stats-wrap" data-more="false">
        <section class="stats-bar" data-testid="stats-bar" data-state="off" aria-label="Build numbers">
          <p class="stats-note" data-testid="tree-mode">
            {treeModeSentence(other?.version ?? null)}
          </p>
          {other && (
            <button
              type="button"
              class="secondary"
              data-testid="tree-mode-switch"
              onClick={() => void chooseVersion(other.version)}
            >
              {`Use ${other.version} with numbers`}
            </button>
          )}
          <button
            type="button"
            class="secondary"
            data-testid="export-game"
            disabled={!treeBuildHasNodes() || session.gameFileState.value === "working"}
            onClick={() => void exportTreeForGame()}
          >
            Export for the game
          </button>
        </section>
      </div>
      <GameFileNotices />
    </>
  );
}

/** The warning about the pinned data, above the numbers (and above the tree mode sentence); nothing when the app carries none. */
function DataNote() {
  const note = dataNoteText();
  if (!note) return null;
  return (
    <p class="data-note" data-testid="data-note" role="status">
      {note}
    </p>
  );
}

export function StatsBar() {
  const sheet = useRef<HTMLDivElement>(null);
  const pull = isPhone.value && engineOn.value && session.stats.value !== null;
  const open = sheetOpen.value;
  // The peek height: down to the end of the next-action card (or of the numbers); the sheet's height reaches the tree's
  // floating buttons through --sheet-h. Both are set from what is on screen, so a longer sentence or a missing card is allowed for.
  useLayoutEffect(() => {
    const el = sheet.current;
    if (!el) return;
    const area = el.parentElement;
    const measure = () => {
      const end =
        el.querySelector<HTMLElement>("[data-peek-end]") ?? el.querySelector<HTMLElement>(".stat-pairs");
      if (end) {
        const peek = end.getBoundingClientRect().bottom - el.getBoundingClientRect().top + 6;
        if (peek > 0) el.style.setProperty("--peek-h", `${Math.ceil(peek)}px`);
      }
      area?.style.setProperty("--sheet-h", `${el.offsetHeight}px`);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(el);
    for (const child of el.querySelectorAll("*"))
      if ((child as HTMLElement).dataset.peekEnd) resize.observe(child);
    const mutate = new MutationObserver(measure);
    mutate.observe(el, { childList: true, subtree: true, characterData: true });
    window.addEventListener("resize", measure);
    return () => {
      resize.disconnect();
      mutate.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [pull, open]);
  return (
    <div class="build-sheet" data-testid="build-sheet" ref={sheet} data-pull={pull} data-open={pull && open}>
      <DataNote />
      {engineOn.value ? <StatsBarWithNumbers /> : <TreeModeBar />}
    </div>
  );
}

function damageNote(stats: Stats, assumed: { tier: GearTier; level: number } | null): string {
  const parts: string[] = [];
  const limit = stats.MinionLimit;
  if (stats.DamageKind === "per minion" && typeof limit === "number" && limit >= 1)
    parts.push(`Up to ${formatNumber(limit)} at once`);
  if (assumed)
    parts.push(`${parts.length === 0 ? "With" : "with"} ${assumed.tier} gear for level ${assumed.level}`);
  return parts.join(", ");
}

/** The pool tile of the phone: the larger of Life and Energy Shield, the other one named below it (shield only when there is some). */
function poolTile(stats: Stats): { key: StatKey; note: string | undefined } {
  const life = shownStat(stats, "Life") ?? 0;
  const shield = shownStat(stats, "EnergyShield") ?? 0;
  if (shield > life) return { key: "EnergyShield", note: `Life ${formatNumber(life)}` };
  return { key: "Life", note: shield > 0 ? `Energy Shield ${formatNumber(shield)}` : undefined };
}

/** The next thing to do, on the phone's sheet: spend free points with Optimise, or follow the leveling guide. */
function NextAction() {
  const free = freePassivePoints.value;
  const open = optimise.phase.value !== "closed";
  // while the gear and gems are being chosen the numbers are not final: the button waits and says why
  const choosing = session.making.value || session.fitting.value;
  const optimiseButton = (primary: boolean) => (
    <button
      type="button"
      class={`optimise-open${primary ? "" : " secondary"}`}
      data-testid="optimise-open"
      aria-expanded={open}
      disabled={choosing}
      onClick={() => (open ? optimise.close() : optimise.open())}
    >
      Optimise
    </button>
  );
  const guideButton = (primary: boolean) => (
    <button
      type="button"
      class={`guide-open${primary ? "" : " secondary"}`}
      data-testid="guide-open"
      aria-haspopup="dialog"
      onClick={openGuide}
    >
      {isPhone.value ? "Guide" : "Leveling guide"}
    </button>
  );
  const view = nextActionView(free, points.value?.passive.max ?? null);
  return (
    <div class="next-card" data-testid="next-action" data-peek-end="true">
      <div class="next-text">
        <b>{view.title}</b>
        <span>{view.sentence}</span>
      </div>
      <div class="next-buttons">
        {view.primary === "optimise" ? optimiseButton(true) : guideButton(true)}
        {view.primary === "optimise" ? guideButton(false) : optimiseButton(false)}
      </div>
      {choosing && (
        <p class="next-why" data-testid="optimise-why">
          Gear and gems are being chosen. Optimise can start when that is done.
        </p>
      )}
    </div>
  );
}

function StatsBarWithNumbers() {
  const state = session.engine.value;
  const stats = session.stats.value;
  const busy = state.kind === "calculating" || state.kind === "starting";
  const scroller = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  // A fade at the right edge while more of the one-row strip is hidden (phone).
  const updateFade = () => {
    const el = scroller.current;
    if (!el || !wrap.current) return;
    wrap.current.dataset.more = String(el.scrollWidth - el.clientWidth - el.scrollLeft > 1);
  };
  useEffect(() => {
    updateFade();
    window.addEventListener("resize", updateFade);
    return () => window.removeEventListener("resize", updateFade);
  }, [state.kind, stats]);

  let body: preact.ComponentChildren;
  if (state.kind === "idle") {
    body = (
      <>
        <div class="start-intro">
          <h2 class="start-title">Plan a build you can play</h2>
          <p class="start-lead" data-testid="start-lead">
            Pick a class and get a build with its passive tree, the gear to look for and a leveling guide.
            Every number comes from Path of Building 2.
          </p>
        </div>
        <p class="stats-note" data-testid="stats-idle">
          Start here: New build picks a class and makes its build.
        </p>
        <div class="stats-buttons">
          <NewBuildButton />
          <ImportButton label="Import a build" secondary />
        </div>
      </>
    );
  } else if (!stats) {
    body = (
      <>
        <p
          class={state.kind === "error" ? "stats-note stats-error" : "stats-note"}
          data-testid="stats-progress"
          role="status"
          style={state.kind === "starting" ? { minWidth: `${startTextWidth(state)}ch` } : undefined}
        >
          {state.kind === "starting"
            ? startText(state)
            : state.kind === "error"
              ? "Could not calculate the build."
              : "Calculating the build"}
        </p>
        {state.kind !== "error" && (
          <div class="stat-skeleton" data-testid="stat-skeleton" aria-hidden="true">
            {[0, 1, 2, 3].map((n) => (
              <span class="stat-skeleton-tile" key={n} />
            ))}
          </div>
        )}
        <div class="stats-buttons">
          {state.kind === "error" && (
            <button type="button" data-testid="stats-retry" onClick={() => session.retryLast()}>
              Try again
            </button>
          )}
          {state.kind === "error" && <ImportButton label="Import" secondary />}
          {state.kind === "error" && <NewBuildButton secondary />}
        </div>
      </>
    );
  } else {
    const groups = session.skillGroups.value.filter((g) => g.enabled || g.index === session.mainSkill.value);
    const first = PAIRS[0] as (typeof PAIRS)[number];
    const pool = poolTile(stats);
    body = (
      <>
        <label class="field stats-skill">
          <span>Main skill</span>
          <select
            data-testid="main-skill"
            value={String(session.mainSkill.value)}
            disabled={groups.length === 0}
            onChange={(e) => void session.chooseMainSkill(Number(e.currentTarget.value))}
          >
            {groups.map((g) => (
              <option key={g.index} value={String(g.index)}>
                {skillGroupName(g)}
              </option>
            ))}
          </select>
        </label>
        <div
          class="stat-pairs"
          data-testid="stat-pairs"
          data-all={isPhone.value ? sheetOpen.value : allNumbers.value}
          aria-busy={busy}
          data-dimmed={busy || state.kind === "error"}
        >
          <Pair stat={first} stats={stats} tile note={damageNote(stats, session.assumedGear.value)} />
          {PAIRS.slice(1)
            .filter((p) => !p.onlyAboveZero || (stats[p.key] ?? 0) > 0)
            .map((p) => (
              <Pair
                key={p.key}
                stat={p}
                stats={stats}
                tile={p.key === "TotalEHP" || p.key === pool.key}
                note={p.key === pool.key ? pool.note : resistNote(stats, p.key, { atMax: false })}
              />
            ))}
          <LowestResist stats={stats} />
        </div>
        <button
          type="button"
          class="secondary all-fold"
          data-testid="stats-all-toggle"
          aria-expanded={allNumbers.value}
          onClick={() => {
            allNumbers.value = !allNumbers.value;
          }}
        >
          {allNumbers.value ? "Fewer numbers" : "All numbers"}
        </button>
        {session.fitting.value && (
          <p class="stats-guess" role="status" data-testid="fit-guess">
            These numbers are a first guess and will change.
          </p>
        )}
        <div class="stats-buttons">
          {state.kind === "error" && (
            <button type="button" data-testid="stats-retry" onClick={() => session.retryLast()}>
              Retry
            </button>
          )}
          {!isPhone.value && <BuildActions />}
        </div>
      </>
    );
  }

  const notice = session.notice.value;
  const fallback = session.fallbackCode.value;
  const assumed = session.assumedGear.value;
  const extraNote = extraPointsNote(extraPoints.value, build.value?.level);
  const requirement = requirementText(missingAttributes(stats));
  const g = graph.value;
  const b = build.value;
  const oddNotes = g && b ? oddValueNotes(stats, keystoneNames(g, b)) : [];
  const uncountedCount = stats ? session.uncounted.value.length : 0;
  const phoneSheet = isPhone.value && stats !== null;
  return (
    <>
      {phoneSheet && (
        <button
          type="button"
          class="sheet-handle"
          data-testid="sheet-handle"
          aria-expanded={sheetOpen.value}
          aria-label={sheetOpen.value ? "Show less" : "Show gear, skills and all numbers"}
          onClick={() => {
            sheetOpen.value = !sheetOpen.value;
          }}
        >
          <span class="grab" aria-hidden="true" />
        </button>
      )}
      <div class="stats-wrap" ref={wrap} data-more="false">
        <section
          class="stats-bar"
          ref={scroller}
          onScroll={updateFade}
          data-testid="stats-bar"
          data-state={state.kind}
          data-numbers={stats ? "true" : undefined}
          aria-label="Build numbers"
        >
          {body}
        </section>
      </div>
      {stats !== null && optimiseAvailable.value && <NextAction />}
      {uncountedCount > 0 && (
        <div class="uncounted-row">
          <button
            type="button"
            class="quiet"
            data-testid="uncounted"
            aria-haspopup="dialog"
            onClick={() => {
              uncountedOpen.value = true;
            }}
          >
            {uncountedLabel(uncountedCount)}
          </button>
        </div>
      )}
      {notice !== "" && (
        <p class="stats-notice" data-testid="stats-notice" role="status">
          {notice}
        </p>
      )}
      <GameFileNotices />
      {assumed && (
        <GearTierRow
          tier={assumed.tier}
          level={assumed.level}
          plan={assumed.gear}
          worn={assumed.wornUniques}
        />
      )}
      {extraNote && (
        <p class="stats-notice" role="status" data-testid="extra-points-note">
          {extraNote}
        </p>
      )}
      {oddNotes.map((text) => (
        <p class="stats-notice" role="status" data-testid="odd-value-note" key={text}>
          {text}
        </p>
      ))}
      {requirement && (
        <p class="stats-notice requirement-note" role="status" data-testid="requirement-note">
          {requirement}
        </p>
      )}
      {fallback !== "" && (
        <div class="stats-fallback">
          <label>
            <span>Your browser refused the clipboard. Copy the code from here.</span>
            <textarea
              readOnly
              rows={3}
              data-testid="copy-fallback"
              value={fallback}
              onFocus={(e) => e.currentTarget.select()}
            />
          </label>
          <button type="button" class="secondary" onClick={() => session.closeFallback()}>
            Close
          </button>
        </div>
      )}
    </>
  );
}
