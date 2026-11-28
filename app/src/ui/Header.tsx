import type { PointCount } from "../tree/rules";
import { Search } from "./Search";
import {
  build,
  changeLevel,
  chooseAscendancy,
  chooseClass,
  graph,
  points,
  redoable,
  redoBuild,
  resetBuild,
  undoable,
  undoBuild,
} from "./state";

function Counter(props: { label: string; count: PointCount; testId: string }) {
  const over = props.count.used > props.count.max;
  const extra = props.count.extra;
  const kept =
    extra > 0 ? `${extra} point${extra === 1 ? "" : "s"} more than Path of Building counts, kept` : "";
  return (
    // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box; the group only carries the label
    <div
      class={over ? "counter over" : "counter"}
      data-testid={props.testId}
      role="group"
      title={kept || undefined}
      aria-label={kept ? `${props.label} ${props.count.used} of ${props.count.max}, ${kept}` : undefined}
    >
      <span class="counter-label">{props.label}</span>
      <span class="counter-value">
        <span data-testid={`${props.testId}-used`}>{props.count.used}</span>
        {" / "}
        <span data-testid={`${props.testId}-max`}>{props.count.max}</span>
      </span>
    </div>
  );
}

export function Header() {
  const g = graph.value;
  const b = build.value;
  const p = points.value;
  if (!g || !b || !p) return <header class="toolbar" />;
  const cls = g.classes[b.classIndex];
  const ascendancies = (cls?.ascendancies ?? [])
    .map((i) => g.ascendancies[i])
    .filter((a) => a?.released === true);
  return (
    <header class="toolbar">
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
          <option value="-1">None</option>
          {ascendancies.map((a) =>
            a ? (
              <option key={a.index} value={String(a.index)}>
                {a.name}
              </option>
            ) : null,
          )}
        </select>
      </label>
      <label class="field level">
        <span>Level</span>
        <input
          data-testid="level-input"
          type="number"
          inputMode="numeric"
          min={1}
          max={100}
          value={b.level}
          onChange={(e) => changeLevel(Number(e.currentTarget.value))}
        />
      </label>
      <Counter label="Passive" count={p.passive} testId="points-passive" />
      <Counter label="Ascendancy" count={p.ascendancy} testId="points-ascendancy" />
      <Search />
      <div class="actions">
        <button type="button" data-testid="undo" disabled={!undoable.value} onClick={undoBuild} title="Undo">
          Undo
        </button>
        <button type="button" data-testid="redo" disabled={!redoable.value} onClick={redoBuild} title="Redo">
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
      </div>
    </header>
  );
}
