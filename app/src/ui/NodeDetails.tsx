import { heat } from "../engine/app-session";
import type { Attribute } from "../tree/build";
import { formatStat } from "./format";
import { stepView } from "./guide-step-view";
import { attributeValueText, HEAT_LABEL, nodeValueText } from "./heat";
import { isPhone } from "./phone";
import { PIN_LABEL, pins } from "./pins";
import {
  allocatePlan,
  chooseAttribute,
  clearTargets,
  type NodeInfo,
  pending,
  pinActionOf,
  plan,
  planBlocked,
  pointer,
  points,
  selected,
  toggleNode,
  togglePin,
  toggleTarget,
} from "./state";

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

const ATTRIBUTES: readonly { id: Attribute; label: string }[] = [
  { id: "strength", label: "Strength" },
  { id: "dexterity", label: "Dexterity" },
  { id: "intelligence", label: "Intelligence" },
];

const attributeLabel = (a: Attribute): string => ATTRIBUTES.find((x) => x.id === a)?.label ?? a;

/**
 * What the node would add to damage or defence, when the heat map is on and has a number for it. A value kept from
 * before the last change of the build is not shown as a number: it says that it is being updated.
 */
function ValueLine(props: { info: NodeInfo }) {
  const { info } = props;
  const h = heat.heat.value;
  if (!h || info.allocated) return null;
  if (info.attribute) {
    return h.attributes ? (
      <div class="node-value" data-testid="node-value">
        {attributeValueText(h.attributes, h.base)}
      </div>
    ) : null;
  }
  const value = h.values[info.index];
  if (value === undefined || Number.isNaN(value)) return null;
  if (h.fresh[info.index] !== 1) {
    return (
      <div class="node-value" data-testid="node-value" data-stale="true">
        {`${HEAT_LABEL[h.mode]}: updating`}
      </div>
    );
  }
  return (
    <div class="node-value" data-testid="node-value">
      {nodeValueText(h.mode, value, h.base)}
    </div>
  );
}

function Body(props: { info: NodeInfo }) {
  const { info } = props;
  return (
    <>
      <div class="node-title">
        <strong data-testid="node-name">{info.name}</strong>
        <span class="node-kind">{info.kind}</span>
      </div>
      {info.attribute && (
        <div class="node-attribute" data-testid="node-attribute">
          {info.attribute.changeable
            ? `Gives ${attributeLabel(info.attribute.chosen)}`
            : `Will give ${attributeLabel(info.attribute.chosen)} (change it once allocated)`}
        </div>
      )}
      <ValueLine info={info} />
      {pins.value.kept.has(info.id) && (
        <div class="node-pin kept" data-testid="node-pin">
          Kept: the search leaves it in
        </div>
      )}
      {pins.value.avoided.has(info.id) && (
        <div class="node-pin avoided" data-testid="node-pin">
          Avoided: the search does not take it
        </div>
      )}
      {info.target && (
        <div class="node-target" data-testid="node-target">
          Marked as target
        </div>
      )}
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
      {!stepView.value && (
        <div class={`node-action ${props.info.action}`} data-testid="tooltip-action">
          {actionText(props.info)}
        </div>
      )}
    </div>
  );
}

/** Bottom bar for touch: the same information plus the button. */
export function SelectionBar(props: { info: NodeInfo }) {
  const { info } = props;
  // in the step view of the guide the tree is shown, not edited
  const stepOn = stepView.value !== null;
  // on a phone Close comes first: the bar is mostly there to look at a node, and Remove is not the big button
  const phone = isPhone.value;
  return (
    <div class="selection-bar" data-testid="selection-bar">
      <div class="selection-text">
        <Body info={info} />
        {!stepOn && <div class={`node-action ${info.action}`}>{actionText(info)}</div>}
        {!stepOn && info.attribute?.changeable && (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset would bring its own box and legend styling
          <div class="attribute-choice" role="group" aria-label="Attribute of this node">
            {ATTRIBUTES.map((a) => (
              <button
                key={a.id}
                type="button"
                class={info.attribute?.chosen === a.id ? "" : "secondary"}
                data-testid={`attribute-${a.id}`}
                aria-pressed={info.attribute?.chosen === a.id}
                onClick={() => chooseAttribute(info.index, a.id)}
              >
                {a.label}
              </button>
            ))}
          </div>
        )}
      </div>
      <div class="selection-buttons">
        {phone && (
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
        )}
        {info.action !== "none" && !stepOn && (
          <button
            type="button"
            data-testid="selection-apply"
            class={info.action === "remove" ? (phone ? "secondary danger-text" : "danger") : ""}
            onClick={() => toggleNode(info.index)}
          >
            {info.action === "allocate" ? "Allocate" : "Remove"}
          </button>
        )}
        {pinActionOf(info) !== null && (
          <button
            type="button"
            class="secondary"
            data-testid="selection-pin"
            title="Keep or avoid in the search (K)"
            onClick={() => togglePin(info.index)}
          >
            {PIN_LABEL[pinActionOf(info) as keyof typeof PIN_LABEL]}
          </button>
        )}
        {info.canTarget && (
          <button
            type="button"
            class="secondary"
            data-testid="selection-target"
            aria-pressed={info.target}
            title="Mark as target (T)"
            onClick={() => toggleTarget(info.index)}
          >
            {info.target ? "Unmark target" : "Mark as target"}
          </button>
        )}
        {!phone && (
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
        )}
      </div>
    </div>
  );
}

/** Text of the target bar: how many targets and what it costs to connect all of them. */
export function targetSummary(count: number, cost: number, blocked: boolean): string {
  const targets = plural(count, "target");
  if (blocked) return `${targets}: not all of them can be connected to this build`;
  return `${targets}: ${plural(cost, "point")} to connect all`;
}

/** Bar over the tree while targets are marked: cost of connecting them all, allocate, clear. */
export function TargetBar() {
  const count = pending.value.length;
  if (count === 0) return null;
  const p = plan.value;
  const blocked = planBlocked.value;
  const free = points.value;
  const short =
    p && free
      ? p.passive > free.passive.max - free.passive.used ||
        p.ascendancy > free.ascendancy.max - free.ascendancy.used
      : false;
  return (
    <div class="target-bar" data-testid="target-bar">
      <span class="target-text" data-testid="target-summary" data-exact={p?.exact ? "true" : "false"}>
        {targetSummary(count, p?.cost ?? 0, blocked)}
      </span>
      {short && (
        <span class="target-warning" data-testid="target-warning">
          Not enough free points
        </span>
      )}
      <button
        type="button"
        data-testid="targets-allocate"
        disabled={!p || p.nodes.length === 0}
        onClick={allocatePlan}
      >
        Allocate all
      </button>
      <button type="button" class="secondary" data-testid="targets-clear" onClick={clearTargets}>
        Clear targets
      </button>
    </div>
  );
}
