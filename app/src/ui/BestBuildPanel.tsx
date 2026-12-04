import { signal } from "@preact/signals";
import { gainsSentence } from "../best/rule";
import type { BestState } from "../best/session";
import type { UniquesVersion } from "../best/uniques";
import { guideSession } from "../engine/app-session";
import { bestSession } from "../engine/best-wiring";
import { openGuide } from "./guide-view";
import { formatNumber } from "./stat-pairs";

const CANNOT_KNOW =
  "The figure is for one target and assumes the skill works without preparation. It does not measure clear speed or feel.";

const PUBLISHED_SENTENCE =
  "Calculated in advance for this game data. Your device would get the same result; it would take about 20 minutes.";

/** Which version the leveling guide is made from: the build that stays open, so a taken-over version gets its own guide. */
export const UNIQUES_GUIDE_SENTENCE =
  "The leveling guide is made from the build above, without these items, unless you take this version over first.";

/** True while the second version is being made a build of the list; the sentence when that failed. */
const taking = signal(false);
const takeError = signal("");
/** Why "Try unique items" was refused; shown with the offer, not with a stage result. */
const tryError = signal("");

const percent = (now: number | null, was: number | null): string => {
  if (now === null || was === null || !(was > 0)) return "";
  const p = Math.round((now / was - 1) * 100);
  return `${p >= 0 ? "+" : "\u2212"}${Math.abs(p)}%`;
};

/** The row under the best build: the unique items of the second version with the gain against the plain one, or why there is none. */
function WithUniques(props: {
  version: UniquesVersion | { none: string };
  plain: { figure: number; ehp: number | null };
  onTaken: () => void;
}) {
  const v = props.version;
  if ("none" in v)
    return (
      <p class="newbuild-hint" data-testid="best-uniques-none">
        {v.none}
      </p>
    );
  const damage = percent(v.figure, props.plain.figure);
  const survival = percent(v.ehp, props.plain.ehp);
  return (
    <div class="best-uniques" data-testid="best-uniques">
      <strong>With unique items</strong>
      <ul data-testid="best-uniques-items">
        {v.items.map((i) => (
          <li key={`${i.slot}|${i.name}`}>
            {i.slot}: {i.name}
          </li>
        ))}
      </ul>
      <p class="best-uniques-gain" data-testid="best-uniques-gain">
        {formatNumber(v.figure)} damage{damage !== "" && ` (${damage})`}
        {v.ehp !== null &&
          `, ${formatNumber(v.ehp)} survival (effective hit points${survival !== "" ? `, ${survival}` : ""})`}
      </p>
      <p class="newbuild-hint" data-testid="best-uniques-note">
        You have to find or trade for these items. The build above needs none of them.
      </p>
      <p class="newbuild-hint" data-testid="best-uniques-guide-note">
        {UNIQUES_GUIDE_SENTENCE}
      </p>
      <button
        type="button"
        class="secondary"
        data-testid="best-uniques-take"
        disabled={taking.value}
        onClick={async () => {
          taking.value = true;
          takeError.value = "";
          const done = await bestSession.takeUniques();
          taking.value = false;
          if (done.error === null) props.onTaken();
          else takeError.value = done.error;
        }}
      >
        Take over this version
      </button>
      {takeError.value !== "" && (
        <p class="import-error" role="alert" data-testid="best-uniques-error">
          {takeError.value}
        </p>
      )}
    </div>
  );
}

/** The stage with unique items while it runs, or the offer to run it for a result that has none yet. */
function UniquesStage(props: { state: Extract<BestState, { kind: "ready" }> }) {
  const { uniques, uniquesError } = props.state;
  if (uniques !== undefined) {
    const p = uniques.progress;
    return (
      <div class="best-uniques" data-testid="best-uniques-running">
        <strong>Unique items</strong>
        <progress
          class="best-progress"
          data-testid="best-uniques-progress"
          aria-label="Unique items progress"
          max={p && p.total > 0 ? p.total : undefined}
          value={p && p.total > 0 ? Math.min(p.done, p.total) : undefined}
        />
        <p role="status" class="newbuild-hint" data-testid="best-uniques-step">
          {p?.text ?? "Unique items: starting"}
        </p>
        <p class="newbuild-hint">The best build above stands without them. Stopping keeps it as it is.</p>
        <button
          type="button"
          class="secondary"
          data-testid="best-uniques-stop"
          onClick={() => void bestSession.stopUniques()}
        >
          Stop
        </button>
      </div>
    );
  }
  return (
    <div class="best-uniques" data-testid="best-uniques-offer">
      <p class="newbuild-hint">
        The same build wearing the unique items that help it most has not been tried. It takes about a quarter
        of an hour on a computer and longer on a phone.
      </p>
      {tryError.value !== "" && (
        <p class="import-error" role="alert" data-testid="best-uniques-refused">
          {tryError.value}
        </p>
      )}
      {uniquesError && (
        <p class="import-error" role="alert" data-testid="best-uniques-failed">
          {uniquesError}
        </p>
      )}
      <button
        type="button"
        class="secondary"
        data-testid="best-uniques-try"
        onClick={() => {
          tryError.value = "";
          if (bestSession.tryUniques() === "busy") tryError.value = bestSession.busyReason.peek();
        }}
      >
        Try unique items
      </button>
    </div>
  );
}

const kindText = (kind: string | null): string => (kind === null ? "" : ` (${kind})`);

/** The reasons a skill is set aside, in the order shown: a heading and one sentence for all skills of the group. */
const ASIDE_GROUPS: readonly { code: string; title: string; why: string }[] = [
  {
    code: "preparation",
    title: "Need preparation",
    why: "the figure assumes something that has to happen first",
  },
  {
    code: "single-target",
    title: "Hit one enemy at a time",
    why: "as a main skill they do not clear groups",
  },
  {
    code: "minions",
    title: "Minions that cannot be compared yet",
    why: "there is no figure for all of them",
  },
  {
    code: "class",
    title: "Do not fit the class",
    why: "the attributes they ask for most are not the class's main attributes",
  },
];

/** The progress of the best-build rule, its result, and what it set aside; replaces the form of the New build dialog while it shows. */
export function BestBuildPanel(props: { onClose: () => void }) {
  const state = bestSession.state.value;
  if (state.kind === "idle") return null;
  // leaving with the plain build stops the stage first: its working build must not be what stays on screen
  const close = async () => {
    await bestSession.stopUniques();
    bestSession.forgetOutcome();
    takeError.value = "";
    tryError.value = "";
    props.onClose();
  };

  if (state.kind === "running") {
    const p = state.progress;
    const total = p?.total ?? 0;
    return (
      <div class="best-panel" data-testid="best-panel">
        <h2 id="newbuild-title">Best build for {state.request.className}</h2>
        <progress
          class="best-progress"
          data-testid="best-progress"
          aria-label="Best build progress"
          max={total > 0 ? total : undefined}
          value={total > 0 ? Math.min(p?.done ?? 0, total) : undefined}
        />
        <p role="status" data-testid="best-step">
          {p?.text ?? "Starting"}
        </p>
        {/* only when the device really calculates: while a published result is opened there is no progress yet */}
        {p !== null && (
          <>
            <p class="newbuild-hint" data-testid="best-leader">
              {p.leader
                ? `Leading so far: ${p.leader.skill}${p.leader.ascendancy ? ` as ${p.leader.ascendancy}` : ""}, ${formatNumber(p.leader.compare)} damage`
                : "No build has been compared yet."}
            </p>
            <p class="newbuild-hint">
              This takes several minutes the first time. What is finished is kept, so a cancelled run goes on
              from there.
            </p>
          </>
        )}
        <div class="dialog-buttons">
          <button
            type="button"
            class="secondary"
            data-testid="best-cancel"
            onClick={() => bestSession.cancel()}
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (state.kind === "failed") {
    return (
      <div class="best-panel" data-testid="best-panel">
        <h2 id="newbuild-title">Best build for {state.request.className}</h2>
        <p class="import-error" role="alert" data-testid="best-failed">
          {state.message}
        </p>
        <div class="dialog-buttons">
          <button type="button" class="secondary" data-testid="best-close" onClick={close}>
            Close
          </button>
        </div>
      </div>
    );
  }

  const r = state.result;
  const w = r.winner;
  const failed = r.pre.filter((row) => row.error !== undefined);
  // strongest first; the rule's own order (candidate, then ascendancy) breaks ties, so the table is the same on every device
  const rows = [...r.final].sort(
    (a, b) => b.compare - a.compare || a.order - b.order || a.ascendancyOrder - b.ascendancyOrder,
  );
  // one kind of figure for all rows ("hit"): said once in the header instead of in each cell
  const kinds = new Set(rows.filter((f) => !f.error && f.damageKind !== null).map((f) => f.damageKind));
  const sharedKind = kinds.size === 1 ? ([...kinds][0] as string) : null;
  const groups = ASIDE_GROUPS.map((g) => ({
    ...g,
    skills: r.setAside.filter((s) => s.code === g.code),
  })).filter((g) => g.skills.length > 0);
  return (
    <div class="best-panel" data-testid="best-panel">
      <h2 id="newbuild-title">Best build for {r.className}</h2>
      {w ? (
        <p data-testid="best-header">
          <strong>{r.buildName}</strong>
          <br />
          <span
            data-testid="best-header-damage"
            data-header-dps={w.totalDps === null ? undefined : formatNumber(w.totalDps)}
          >
            {formatNumber(w.figure)} damage{kindText(w.damageKind)}
          </span>
          {w.ehp !== null && <span>, {formatNumber(w.ehp)} survival (effective hit points)</span>}
        </p>
      ) : (
        <p class="import-error" data-testid="best-none">
          No build could be compared.
        </p>
      )}
      {w && state.kind === "ready" && r.withUniques === undefined && <UniquesStage state={state} />}
      {w && r.withUniques && (
        <WithUniques version={r.withUniques} plain={{ figure: w.figure, ehp: w.ehp }} onTaken={close} />
      )}
      <div class="best-table-area">
        <table class="best-table" data-testid="best-table">
          <thead>
            <tr>
              <th>Skill</th>
              <th class="best-asc-col">Ascendancy</th>
              <th>{sharedKind === null ? "Damage" : `Damage (${sharedKind})`}</th>
              <th title="Effective hit points (EHP)">Survival</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => {
              const chosen = w !== null && f.id === w.id && f.ascendancy === w.ascendancy;
              return (
                <tr
                  key={`${f.id}|${f.ascendancy}`}
                  data-testid="best-row"
                  data-chosen={chosen ? "true" : undefined}
                  aria-current={chosen ? "true" : undefined}
                >
                  <td>
                    {f.name}
                    {chosen ? " (chosen)" : ""}
                    <small class="best-asc-inline newbuild-hint" data-testid="best-asc-inline">
                      <br />
                      {f.ascendancy || "no ascendancy"}
                    </small>
                    {gainsSentence(f.gains) !== "" && (
                      <small class="newbuild-hint" data-testid="best-gains">
                        <br />
                        {gainsSentence(f.gains)}
                      </small>
                    )}
                  </td>
                  <td class="best-asc-col">{f.ascendancy || "none"}</td>
                  <td>
                    {f.error
                      ? f.error
                      : `${formatNumber(f.figure)}${sharedKind === null ? kindText(f.damageKind) : ""}`}
                  </td>
                  <td>{f.error || f.ehp === null ? "" : formatNumber(f.ehp)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {failed.length > 0 && (
        <p class="newbuild-hint" data-testid="best-failed-rows">
          Could not be tried: {failed.map((f) => f.name).join(", ")}.
        </p>
      )}
      <details class="best-aside" data-testid="best-set-aside">
        <summary>Set aside ({r.setAside.length})</summary>
        <ul>
          {groups.map((g) => (
            <li key={g.code} data-testid="best-aside-group">
              <strong>
                {g.title} ({g.skills.length})
              </strong>
              : {g.why}. {g.skills.map((s) => s.name).join(", ")}.
            </li>
          ))}
        </ul>
      </details>
      {r.source === "published" && (
        <p class="newbuild-hint" data-testid="best-published">
          {PUBLISHED_SENTENCE}
        </p>
      )}
      <p class="newbuild-hint" data-testid="best-cannot-know">
        {CANNOT_KNOW}
      </p>
      <div class="dialog-buttons">
        <button
          type="button"
          data-testid="best-guide"
          onClick={async () => {
            await close();
            openGuide();
            void guideSession.makeGuideNow();
          }}
        >
          Make the leveling guide
        </button>
        <button type="button" class="secondary" data-testid="best-close" onClick={close}>
          Close
        </button>
      </div>
    </div>
  );
}
