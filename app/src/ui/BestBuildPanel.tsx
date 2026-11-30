import { guideSession } from "../engine/app-session";
import { bestSession } from "../engine/best-wiring";
import { openGuide } from "./guide-view";
import { formatNumber } from "./stat-pairs";

const CANNOT_KNOW =
  "The figure is for one target and assumes the skill works without preparation. It does not measure clear speed or feel.";

const kindText = (kind: string | null): string => (kind === null ? "" : ` (${kind})`);

/** The progress of the best-build rule, its result, and what it set aside; replaces the form of the New build dialog while it shows. */
export function BestBuildPanel(props: { onClose: () => void }) {
  const state = bestSession.state.value;
  if (state.kind === "idle") return null;
  const close = () => {
    bestSession.forgetOutcome();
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
        <p class="newbuild-hint" data-testid="best-leader">
          {p?.leader
            ? `Leading so far: ${p.leader.skill}${p.leader.ascendancy ? ` as ${p.leader.ascendancy}` : ""}, ${formatNumber(p.leader.compare)} damage`
            : "No build has been compared yet."}
        </p>
        <p class="newbuild-hint">
          This takes several minutes the first time. What is finished is kept, so a cancelled run goes on from
          there.
        </p>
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
          {w.ehp !== null && <span>, {formatNumber(w.ehp)} effective hit points</span>}
          {w.totalDps !== null && formatNumber(w.totalDps) !== formatNumber(w.figure) && (
            <>
              <br />
              <span class="newbuild-hint" data-testid="best-header-note">
                The build's header shows {formatNumber(w.totalDps)}: hits only, without damage over time.
              </span>
            </>
          )}
        </p>
      ) : (
        <p class="import-error" data-testid="best-none">
          No build could be compared.
        </p>
      )}
      <div class="best-table-area">
        <table class="best-table" data-testid="best-table">
          <thead>
            <tr>
              <th>Skill</th>
              <th>Ascendancy</th>
              <th>Damage</th>
              <th>EHP</th>
            </tr>
          </thead>
          <tbody>
            {r.final.map((f) => {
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
                  </td>
                  <td>{f.ascendancy || "none"}</td>
                  <td>{f.error ? f.error : `${formatNumber(f.figure)}${kindText(f.damageKind)}`}</td>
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
          {r.setAside.map((s) => (
            <li key={s.id} data-testid="best-aside-item">
              <strong>{s.name}</strong>: {s.reason}
            </li>
          ))}
        </ul>
      </details>
      <p class="newbuild-hint" data-testid="best-cannot-know">
        {CANNOT_KNOW}
      </p>
      <div class="dialog-buttons">
        <button
          type="button"
          data-testid="best-guide"
          onClick={() => {
            close();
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
