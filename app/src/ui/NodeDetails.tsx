import { formatStat } from "./format";
import { type NodeInfo, pointer, selected, toggleNode } from "./state";

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** One line on what a click or the button does. */
export function actionText(info: NodeInfo): string {
  const pool = info.pool === "ascendancy" ? "ascendancy point" : "point";
  if (info.action === "allocate")
    return `Allocate: ${plural(info.nodes.length, "node")}, ${plural(info.cost, pool)}`;
  if (info.action === "remove") {
    const others = info.nodes.length - 1;
    return others > 0 ? `Remove: also removes ${plural(others, "other node")}` : "Remove: 1 node";
  }
  return info.reason ?? "";
}

function Body(props: { info: NodeInfo }) {
  const { info } = props;
  return (
    <>
      <div class="node-title">
        <strong data-testid="node-name">{info.name}</strong>
        <span class="node-kind">{info.kind}</span>
      </div>
      {info.stats.length > 0 && (
        <ul class="node-stats">
          {info.stats.map((s, k) => (
            <li key={k}>{formatStat(s)}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Mouse tooltip next to the pointer. */
export function Tooltip(props: { info: NodeInfo; width: number; height: number }) {
  const { x, y } = pointer.value;
  const left = Math.min(x + 18, Math.max(8, props.width - 300));
  const top = y + 18 + 160 > props.height ? Math.max(8, y - 170) : y + 18;
  return (
    <div class="tooltip" data-testid="tooltip" style={{ left: `${left}px`, top: `${top}px` }}>
      <Body info={props.info} />
      <div class={`node-action ${props.info.action}`} data-testid="tooltip-action">
        {actionText(props.info)}
      </div>
    </div>
  );
}

/** Bottom bar for touch: the same information plus the button. */
export function SelectionBar(props: { info: NodeInfo }) {
  const { info } = props;
  return (
    <div class="selection-bar" data-testid="selection-bar">
      <div class="selection-text">
        <Body info={info} />
        <div class={`node-action ${info.action}`}>{actionText(info)}</div>
      </div>
      <div class="selection-buttons">
        {info.action !== "none" && (
          <button
            type="button"
            data-testid="selection-apply"
            class={info.action === "remove" ? "danger" : ""}
            onClick={() => toggleNode(info.index)}
          >
            {info.action === "allocate" ? "Allocate" : "Remove"}
          </button>
        )}
        <button
          type="button"
          class="secondary"
          data-testid="selection-close"
          onClick={() => {
            selected.value = -1;
          }}
        >
          Close
        </button>
      </div>
    </div>
  );
}
