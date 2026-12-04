import { useEffect, useState } from "preact/hooks";
import { optimiseAvailable, session } from "../engine/app-session";
import { levelPoints, type PointCount, QUEST_POINTS } from "../tree/rules";
import { aboutOpen } from "./AboutDialog";
import { openBuilds, openEntry } from "./builds";
import { VersionSetting } from "./DataLine";
import { openGuide } from "./guide-view";
import { isPhone } from "./phone";
import { Search, SearchField } from "./Search";
import { BuildActions } from "./StatsBar";
import { commandKey } from "./shortcut";
import {
  build,
  chooseAscendancy,
  chooseClass,
  commitLevelText,
  graph,
  points,
  redoable,
  redoBuild,
  resetBuild,
  searchOpen,
  searchQuery,
  undoable,
  undoBuild,
} from "./state";

const questNote = (level: number): string =>
  `Includes ${levelPoints.value?.(level).quest ?? QUEST_POINTS} points from quests.`;

function Counter(props: {
  label: string;
  short?: string;
  count: PointCount;
  testId: string;
  /** One plain sentence about what the figure holds. */
  note?: string;
}) {
  const over = props.count.used > props.count.max;
  const extra = props.count.extra;
  const kept =
    extra > 0
      ? `${extra} point${extra === 1 ? "" : "s"} more than ${levelPoints.value ? "a character has at this level" : "Path of Building counts"}, kept`
      : "";
  const hint = [props.note ?? "", kept ? `${kept}.` : ""].filter(Boolean).join(" ");
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box; the group only carries the label
    <div
      class={over ? "counter over" : "counter"}
      data-testid={props.testId}
      role="group"
      title={hint || undefined}
      aria-label={
        hint
          ? `${props.label} ${props.count.used} of ${props.count.max}. ${hint}`
          : props.short
            ? `${props.label} ${props.count.used} of ${props.count.max}`
            : undefined
      }
    >
      <span class="counter-label">{props.short ?? props.label}</span>
      <span class="counter-value">
        <span data-testid={`${props.testId}-used`}>{props.count.used}</span>
        {" / "}
        <span data-testid={`${props.testId}-max`}>{props.count.max}</span>
      </span>
    </div>
  );
}

/** Level, Reset and the game version: used now and then, so they sit one tap behind a button on a phone. */
function MoreSheet(props: { onClose: () => void }) {
  const b = build.value;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") props.onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [props.onClose]);
  const entry = openEntry.value;
  if (!b) return null;
  return (
    <>
      <button
        type="button"
        class="more-backdrop"
        data-testid="more-backdrop"
        aria-label="Close"
        tabIndex={-1}
        onClick={props.onClose}
      />
      <section class="more-sheet" data-testid="more-sheet" aria-label="More settings">
        <span class="more-grab" aria-hidden="true" />
        <h2 class="more-title">More</h2>
        <button
          type="button"
          class="secondary builds-row"
          data-testid="builds-more"
          onClick={() => {
            props.onClose();
            openBuilds();
          }}
        >
          <span>Builds</span>
          <span class="builds-row-name" data-testid="builds-more-name">
            {entry?.name ?? ""}
          </span>
        </button>
        <label class="field level">
          <span>Build level</span>
          <input
            data-testid="level-input"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            value={b.level}
            onChange={(e) => showLevel(e.currentTarget, commitLevelText(e.currentTarget.value))}
          />
        </label>
        <p class="more-note" data-testid="quest-note">
          {questNote(b.level)}
        </p>
        {optimiseAvailable.value && (
          <button
            type="button"
            class="secondary builds-row"
            data-testid="guide-more"
            onClick={() => {
              props.onClose();
              openGuide();
            }}
          >
            <span>Leveling guide</span>
          </button>
        )}
        {session.stats.value && (
          <div class="more-actions" data-testid="more-actions">
            <BuildActions onDone={props.onClose} />
          </div>
        )}
        <VersionSetting />
        <div class="more-foot">
          <button
            type="button"
            class="secondary"
            data-testid="reset"
            disabled={b.allocated.size === 0}
            onClick={() => {
              resetBuild();
              props.onClose();
            }}
          >
            Reset build
          </button>
          <button
            type="button"
            class="secondary"
            data-testid="about-open"
            onClick={() => {
              aboutOpen.value = true;
              props.onClose();
            }}
          >
            About
          </button>
        </div>
      </section>
    </>
  );
}

/** Puts the field back to the level the build holds (a cleared, clamped or rounded entry would stay on screen). */
function showLevel(input: HTMLInputElement, level: number | null): void {
  if (level !== null) input.value = String(level);
}

export function Header() {
  const g = graph.value;
  const b = build.value;
  const p = points.value;
  const [more, setMore] = useState(false);
  const phone = isPhone.value;
  if (!g || !b || !p) return <header class="toolbar" />;
  const cls = g.classes[b.classIndex];
  const ascendancies = (cls?.ascendancies ?? [])
    .map((i) => g.ascendancies[i])
    .filter((a) => a?.released === true);
  return (
    <>
      <header class="toolbar">
        {!phone && (
          <button
            type="button"
            class="secondary builds-open"
            data-testid="builds-open"
            title={openEntry.value?.name ?? "Builds"}
            aria-haspopup="dialog"
            onClick={openBuilds}
          >
            {openEntry.value?.name ?? "Builds"}
          </button>
        )}
        <label class="field">
          <span>Class</span>
          <select
            data-testid="class-select"
            value={String(b.classIndex)}
            onChange={(e) => chooseClass(Number(e.currentTarget.value))}
          >
            {g.classes.map((c) => (
              <option key={c.index} value={String(c.index)} disabled={c.startNode < 0}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label class="field">
          <span>Ascendancy</span>
          <select
            data-testid="ascendancy-select"
            value={String(b.ascendancyIndex)}
            disabled={ascendancies.length === 0}
            onChange={(e) => chooseAscendancy(Number(e.currentTarget.value))}
          >
            <option value="-1">No ascendancy</option>
            {ascendancies.map((a) =>
              a ? (
                <option key={a.index} value={String(a.index)}>
                  {a.name}
                </option>
              ) : null,
            )}
          </select>
        </label>
        {!phone && (
          <label class="field level">
            <span>Level</span>
            <input
              data-testid="level-input"
              type="number"
              inputMode="numeric"
              min={1}
              max={100}
              value={b.level}
              onChange={(e) => showLevel(e.currentTarget, commitLevelText(e.currentTarget.value))}
            />
          </label>
        )}
        <Counter
          label="Passive"
          short={phone ? "Passive" : undefined}
          count={p.passive}
          testId="points-passive"
          note={questNote(build.value?.level ?? 1)}
        />
        <Counter
          label="Ascendancy"
          short={phone ? "Asc." : undefined}
          count={p.ascendancy}
          testId="points-ascendancy"
        />
        {phone ? (
          <button
            type="button"
            class="secondary more-toggle"
            data-testid="more-toggle"
            aria-label="More"
            aria-expanded={more}
            aria-haspopup="dialog"
            onClick={() => setMore((m) => !m)}
          >
            <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor" aria-hidden="true">
              <circle cx="5" cy="12" r="2" />
              <circle cx="12" cy="12" r="2" />
              <circle cx="19" cy="12" r="2" />
            </svg>
          </button>
        ) : (
          <>
            <Search />
            <div class="actions">
              <button
                type="button"
                data-testid="undo"
                disabled={!undoable.value}
                onClick={undoBuild}
                title={`Undo (${commandKey()}+Z)`}
              >
                Undo
              </button>
              <button
                type="button"
                data-testid="redo"
                disabled={!redoable.value}
                onClick={redoBuild}
                title={`Redo (${commandKey()}+Y or ${commandKey()}+Shift+Z)`}
              >
                Redo
              </button>
              <button
                type="button"
                class="secondary"
                data-testid="reset"
                disabled={b.allocated.size === 0}
                onClick={resetBuild}
              >
                Reset
              </button>
              <button
                type="button"
                class="secondary"
                data-testid="about-open"
                aria-haspopup="dialog"
                onClick={() => {
                  aboutOpen.value = true;
                }}
              >
                About
              </button>
            </div>
          </>
        )}
        {phone && more && <MoreSheet onClose={() => setMore(false)} />}
      </header>
      {phone && (searchOpen.value || searchQuery.value !== "") && (
        <div class="search-row">
          <SearchField />
        </div>
      )}
    </>
  );
}
