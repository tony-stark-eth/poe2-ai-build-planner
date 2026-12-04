import { useEffect, useRef, useState } from "preact/hooks";
import { BEST_BUILD_LEVEL } from "../best/rule";
import { session } from "../engine/app-session";
import { bestSession } from "../engine/best-wiring";
import type { GearTier, SkillInfo } from "../engine/protocol";
import type { SkillFactsFile } from "../rules/skill-facts";
import { BestBuildPanel } from "./BestBuildPanel";
import { GearTierChoice } from "./GearTierChoice";
import {
  factLine,
  mainAttributes,
  needsText,
  newBuildClasses,
  pickable,
  rowTags,
  type UsableIds,
  usable,
  visibleSkills,
} from "./newbuild-skills";
import { createProgress, startText } from "./progress-text";
import { build, graph } from "./state";

type SkillsState =
  | { kind: "loading" }
  | { kind: "ready"; skills: SkillInfo[] }
  | { kind: "error"; message: string };

export function NewBuildDialog() {
  const open = session.newBuildOpen.value;
  const g = graph.value;
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  /** The two paths at the top, or the skill form behind "Choose a skill". */
  const [path, setPath] = useState<"choose" | "skill">("choose");
  const [classIndex, setClassIndex] = useState(0);
  const [ascendancy, setAscendancy] = useState(-1);
  const [level, setLevel] = useState(1);
  const [filter, setFilter] = useState("");
  const [skillId, setSkillId] = useState("");
  const [gear, setGear] = useState<GearTier>("typical");
  const [helpers, setHelpers] = useState(true);
  const [skills, setSkills] = useState<SkillsState>({ kind: "loading" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  /** While creating: whether the engine has reported a step yet, and the furthest the bar has been (it never goes back). */
  const seenStep = useRef(false);
  const furthest = useRef(0);
  // Which skills give a figure: unknown (null) until the engine has said; an error leaves it unknown.
  const [usableIds, setUsableIds] = useState<UsableIds>(null);
  const [checking, setChecking] = useState(false);
  // The sentences of the skill facts; none until read, and none when the game version has no file.
  const [facts, setFacts] = useState<SkillFactsFile | null>(null);

  const load = () => {
    setSkills({ kind: "loading" });
    void session
      .skills()
      .then((r) =>
        setSkills("error" in r ? { kind: "error", message: r.error } : { kind: "ready", skills: r.skills }),
      );
  };

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) {
      const b = build.peek();
      const choices = g ? newBuildClasses(g) : [];
      const first = choices[0]?.index ?? 0;
      setClassIndex(b && choices.some((c) => c.index === b.classIndex) ? b.classIndex : first);
      setAscendancy(-1);
      setPath("choose");
      // the level on screen only means something once a build with numbers is loaded
      setLevel(b && session.hasBuild.peek() ? b.level : 1);
      setFilter("");
      setSkillId("");
      setGear("typical");
      setHelpers(true);
      setError("");
      el.showModal();
      load();
      setFacts(null);
      void session.skillFacts().then(setFacts);
      setUsableIds(null);
      setChecking(true);
      void session.usableSkills().then((r) => {
        setUsableIds("ids" in r ? r.ids : null);
        setChecking(false);
      });
    } else if (!open && el.open) el.close();
  }, [open]);

  if (!g) return null;
  const cls = g.classes[classIndex];
  const ascendancies = g.ascendancies.filter((a) => a.classIndex === classIndex && a.released);
  const validLevel = Number.isFinite(level) && level >= 1 && level <= 100;
  const all = skills.kind === "ready" ? skills.skills : [];
  const mains = mainAttributes(cls);
  const shown = visibleSkills(all, filter, level, mains, usableIds);
  const chosen = all.find((s) => s.id === skillId && pickable(s, level, usableIds)) ?? null;

  const focusOption = (from: number, step: 1 | -1) => {
    const options = [...(list.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? [])];
    options[Math.min(options.length - 1, Math.max(0, from + step))]?.focus();
  };
  const onListKey = (e: KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const options = [...(list.current?.querySelectorAll<HTMLButtonElement>("button:not([disabled])") ?? [])];
    const at = options.indexOf(document.activeElement as HTMLButtonElement);
    focusOption(at, e.key === "ArrowDown" ? 1 : -1);
  };

  const create = async () => {
    if (busy || !chosen || !cls || !validLevel) return;
    seenStep.current = false;
    furthest.current = 0;
    setBusy(true);
    setError("");
    try {
      const ascName = g.ascendancies[ascendancy]?.name;
      const result = await session.createBuild({
        className: cls.name,
        ...(ascName ? { ascendancyName: ascName } : {}),
        level,
        skill: chosen.id,
        gear,
        ...(helpers && { companions: true }),
      });
      if (result.error) setError(result.error);
      else await result.done;
    } finally {
      setBusy(false);
    }
  };

  const startBest = () => {
    if (!cls || busy) return;
    setError("");
    if (bestSession.start({ className: cls.name, gearTier: gear }) === "busy")
      setError(bestSession.busyReason.peek() || "The best-build rule cannot start now.");
  };

  const engineState = session.engine.value;
  const step = session.step.value;
  if (step) seenStep.current = true;
  const made = busy ? createProgress({ engine: engineState, step, seen: seenStep.current }) : null;
  if (made) furthest.current = Math.max(furthest.current, made.fraction);
  const bestShows = bestSession.state.value.kind !== "idle";
  return (
    <dialog
      ref={dialog}
      class="newbuild-dialog"
      data-testid="newbuild-dialog"
      aria-labelledby="newbuild-title"
      onClose={() => {
        session.newBuildOpen.value = false;
        // a finished or failed run is shown once; a run that is going stays and shows again when the dialog opens
        if (bestSession.state.peek().kind !== "running")
          void bestSession.stopUniques().then(() => bestSession.forgetOutcome());
      }}
    >
      {bestShows && <BestBuildPanel onClose={() => (session.newBuildOpen.value = false)} />}
      <form
        method="dialog"
        hidden={bestShows}
        onSubmit={(e) => {
          e.preventDefault();
          void create();
        }}
      >
        <h2 id="newbuild-title">Start a new build</h2>
        <div class="newbuild-pick">
          <label class="field">
            <span>Class</span>
            <select
              data-testid="newbuild-class"
              value={String(classIndex)}
              onChange={(e) => {
                setClassIndex(Number(e.currentTarget.value));
                setAscendancy(-1);
              }}
            >
              {newBuildClasses(g).map((c) => (
                <option key={c.index} value={String(c.index)}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {path === "skill" && (
            <label class="field">
              <span>Ascendancy</span>
              <select
                data-testid="newbuild-ascendancy"
                value={String(ascendancy)}
                disabled={ascendancies.length === 0}
                onChange={(e) => setAscendancy(Number(e.currentTarget.value))}
              >
                <option value="-1">None</option>
                {ascendancies.map((a) => (
                  <option key={a.index} value={String(a.index)}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {path === "skill" && (
            <label class="field level">
              <span>Level</span>
              <input
                data-testid="newbuild-level"
                type="number"
                inputMode="numeric"
                min={1}
                max={100}
                value={Number.isFinite(level) ? level : ""}
                onInput={(e) =>
                  setLevel(e.currentTarget.value === "" ? Number.NaN : Number(e.currentTarget.value))
                }
              />
            </label>
          )}
        </div>
        {path === "choose" && (
          <div class="newbuild-paths" data-testid="newbuild-paths">
            <button
              type="button"
              class="newbuild-path newbuild-best"
              data-testid="newbuild-best"
              disabled={busy || skills.kind !== "ready"}
              onClick={startBest}
            >
              <span class="newbuild-path-name">{`Best build for ${cls?.name ?? "my class"}`}</span>
              <span class="newbuild-path-note">
                {`Recommended. A level ${BEST_BUILD_LEVEL} build with ${gear} gear. Its main skill may only be usable later than level 1: the guide says what to play until then.`}
              </span>
            </button>
            <button
              type="button"
              class="secondary newbuild-path"
              data-testid="newbuild-path-skill"
              onClick={() => setPath("skill")}
            >
              <span class="newbuild-path-name">Choose a skill</span>
              <span class="newbuild-path-note">
                Pick the ascendancy, main skill, level and gear yourself.
              </span>
            </button>
          </div>
        )}
        {path === "skill" && (
          <>
            <div class="field newbuild-gear">
              <span id="newbuild-gear-label">Gear</span>
              <GearTierChoice value={gear} onChange={setGear} testid="newbuild-gear" lines />
            </div>
            <label class="newbuild-helpers">
              <input
                type="checkbox"
                data-testid="newbuild-helpers"
                checked={helpers}
                onChange={(e) => setHelpers(e.currentTarget.checked)}
              />
              <span>Add helper skills (curses, marks, buffs)</span>
            </label>
            <label class="field newbuild-filter">
              <span>Skill</span>
              <input
                type="search"
                data-testid="newbuild-skill-filter"
                placeholder="Search skills, for example fire or bow"
                autocomplete="off"
                value={filter}
                onInput={(e) => setFilter(e.currentTarget.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.preventDefault();
                  else if (e.key === "ArrowDown") {
                    e.preventDefault();
                    focusOption(-1, 1);
                  }
                }}
              />
            </label>
            <div class="newbuild-list-area" ref={list}>
              {skills.kind === "loading" && (
                <p class="newbuild-message" role="status" data-testid="newbuild-loading">
                  {engineState.kind === "starting" ? startText(engineState) : "Loading skills…"}
                </p>
              )}
              {skills.kind === "error" && (
                <div class="newbuild-message" data-testid="newbuild-skills-error">
                  <p>{skills.message}</p>
                  <button type="button" class="secondary" data-testid="newbuild-retry" onClick={load}>
                    Try again
                  </button>
                </div>
              )}
              {skills.kind === "ready" && (
                <>
                  <div
                    class="newbuild-list"
                    role="listbox"
                    aria-label="Skills"
                    data-testid="newbuild-skill-list"
                    onKeyDown={onListKey}
                  >
                    {shown.shown.map((s) => {
                      const ok = pickable(s, level, usableIds);
                      const levelOk = usable(s, level);
                      const tags = rowTags(s);
                      const needs = needsText(s, mains);
                      const fact = factLine(s.name, facts);
                      return (
                        <button
                          key={s.id}
                          type="button"
                          role="option"
                          class="newbuild-skill"
                          data-testid="newbuild-skill"
                          data-skill-id={s.id}
                          aria-selected={chosen?.id === s.id}
                          disabled={!ok}
                          onClick={() => setSkillId(s.id)}
                        >
                          <span class="newbuild-skill-name">{s.name}</span>
                          <span class="newbuild-skill-meta">
                            {[
                              ...(ok
                                ? [s.gemType, ...tags]
                                : [levelOk ? "cannot be a main skill" : `from level ${s.minLevel}`]),
                              ...(needs ? [needs] : []),
                            ].join(" · ")}
                          </span>
                          {fact && (
                            <span class="newbuild-skill-fact" data-testid="newbuild-skill-fact">
                              {fact}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {shown.shown.length === 0 && <p class="newbuild-message">No skill matches.</p>}
                  </div>
                  {shown.more > 0 && (
                    <p
                      class="newbuild-more"
                      data-testid="newbuild-more"
                    >{`${shown.more} more: type to narrow the list.`}</p>
                  )}
                </>
              )}
            </div>
            {checking && (
              <p class="newbuild-hint" role="status" data-testid="newbuild-checking">
                Checking which skills can be a main skill…
              </p>
            )}
            <p class="newbuild-hint newbuild-hint-extra" data-testid="newbuild-hint">
              Skills of other classes work too; they cost a few extra points. Auras, curses and other buffs
              cannot be the main skill.
            </p>
          </>
        )}
        <p id="newbuild-error" class="import-error" data-testid="newbuild-error" role="alert">
          {error}
        </p>
        {made && (
          <div class="newbuild-progress">
            <p class="newbuild-hint" role="status" data-testid="newbuild-progress">
              {made.text}
            </p>
            <div
              class="optimise-bar"
              role="progressbar"
              aria-label="Making the build"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(furthest.current * 100)}
            >
              <div class="optimise-bar-fill" style={{ width: `${furthest.current * 100}%` }} />
            </div>
          </div>
        )}
        {path === "skill" && !busy && !chosen && (
          <p class="newbuild-hint newbuild-create-why" data-testid="newbuild-create-why">
            Choose a skill first
          </p>
        )}
        <div class="dialog-buttons">
          {path === "skill" && (
            <button type="submit" data-testid="newbuild-create" disabled={busy || !chosen || !validLevel}>
              {busy ? "Creating" : "Create build"}
            </button>
          )}
          {path === "skill" && (
            <button
              type="button"
              class="secondary"
              data-testid="newbuild-path-back"
              disabled={busy}
              onClick={() => setPath("choose")}
            >
              Back
            </button>
          )}
          <button
            type="button"
            class="secondary"
            data-testid="newbuild-cancel"
            onClick={() => {
              session.newBuildOpen.value = false;
            }}
          >
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
