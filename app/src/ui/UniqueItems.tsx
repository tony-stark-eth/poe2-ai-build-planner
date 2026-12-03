import { useEffect, useState } from "preact/hooks";
import { guideSession, optimise, rankSession, session, uniqueSession } from "../engine/app-session";
import { bestRunning } from "../engine/best-state";
import type { WearSlot } from "../engine/protocol";
import { ensurePrices, uniquePrices } from "../prices/price-store";
import { type PricesFile, priceLine, pricesNote, tradeUrl } from "../prices/prices";
import { ExternalLink } from "./ExternalLink";
import { type UniqueGroupView, type UniqueRowView, uniqueBusySentence, uniquesViewOf } from "./unique-view";

/** The lines PoB2 does not calculate, folded under their count. */
export function NotCalculated(props: { value: { summary: string; lines: string[] } }) {
  return (
    <details class="unique-effects" data-testid="unique-not-calculated">
      <summary class="unique-effects-summary">{props.value.summary}</summary>
      <ul class="unique-effects-list">
        {props.value.lines.map((line, i) => (
          <li key={i}>{line}</li>
        ))}
      </ul>
    </details>
  );
}

function Row(props: {
  row: UniqueRowView;
  /** The price line; null while there is no price file. */
  price: string | null;
  /** The trade search; null until its address is built or when there is no file. */
  link: string | null;
  disabled: boolean;
  onWear: (slot: WearSlot, name: string) => void;
}) {
  const { row } = props;
  return (
    <li class="unique-row" data-testid="unique-row" data-slot={row.slot}>
      <div class="unique-row-main">
        <p class="unique-row-name">
          <strong data-testid="unique-name">{row.name}</strong>
          {row.base !== "" && <span class="unique-row-base"> ({row.base})</span>}
        </p>
        <p class="unique-row-meta">
          <span data-testid="unique-slot">{row.slot}</span>
          {" · "}
          <span data-testid="unique-level">{row.level}</span>
        </p>
        <p class="unique-row-figures">
          <span data-testid="unique-damage">{row.damage}</span>
          {" · "}
          <span data-testid="unique-survival">{row.survival}</span>
        </p>
        {row.lacks !== null && (
          <p class="unique-row-note" data-testid="unique-lacks">
            {row.lacks}
          </p>
        )}
        {row.grants !== null && (
          <p class="unique-row-note" data-testid="unique-grants">
            {row.grants}
          </p>
        )}
        {props.price !== null && (
          <p class="unique-row-price" data-testid="unique-price">
            {props.price}
          </p>
        )}
        {props.link !== null && (
          <p class="unique-row-trade">
            <ExternalLink href={props.link} testId="unique-trade">
              Find it on the trade site
            </ExternalLink>
          </p>
        )}
        {row.notCalculated && <NotCalculated value={row.notCalculated} />}
        {row.error !== null && <p class="unique-row-note">{row.error}</p>}
      </div>
      <button
        type="button"
        class="unique-wear"
        data-testid="unique-wear"
        disabled={props.disabled}
        onClick={() => props.onWear(row.slot, row.wearName)}
      >
        Wear it
      </button>
    </li>
  );
}

function Group(props: {
  group: UniqueGroupView;
  prices: PricesFile | null;
  links: Record<string, string>;
  disabled: boolean;
  onWear: (slot: WearSlot, name: string) => void;
}) {
  return (
    <section class="unique-group" data-testid="unique-group" data-verdict={props.group.verdict}>
      <h4>{props.group.title}</h4>
      <ul class="unique-group-list">
        {props.group.rows.map((row) => (
          <Row
            key={row.key}
            row={row}
            price={props.prices === null ? null : priceLine(props.prices, row.name, row.base)}
            link={props.links[row.key] ?? null}
            disabled={props.disabled}
            onWear={props.onWear}
          />
        ))}
      </ul>
    </section>
  );
}

/** The section "Unique items" of the gear dialog: find, list, wear. */
export function UniqueItems(props: {
  /** True while a fit runs (the player's own change or the wear of an item). */
  fitting: boolean;
  onWear: (slot: WearSlot, name: string) => void;
}) {
  const [refused, setRefused] = useState("");
  const state = uniqueSession.state.value;
  const view = uniquesViewOf(state, uniqueSession.stale.value);
  const start = async () => {
    setRefused("");
    const answer = await uniqueSession.start();
    if (answer === "busy")
      setRefused(
        uniqueBusySentence({
          fit: session.fitting.peek() || session.making.peek(),
          optimise: optimise.phase.peek() === "running",
          guide: guideSession.guide.peek().kind === "running",
          rank: rankSession.running.peek(),
          best: bestRunning.peek(),
        }),
      );
    else if (typeof answer === "object") setRefused(answer.refused);
  };
  // the price file is asked for once the list is shown; the trade links are packed (asynchronously) once rows and file are there
  const shown = view.kind === "ready";
  useEffect(() => {
    if (shown) void ensurePrices();
  }, [shown]);
  const priceState = uniquePrices.value;
  const prices = typeof priceState === "object" ? priceState : null;
  const [links, setLinks] = useState<Record<string, string>>({});
  const rows = view.kind === "ready" ? view.groups.flatMap((g) => g.rows) : [];
  const rowsKey = rows.map((r) => r.key).join("\n");
  useEffect(() => {
    if (prices === null || rows.length === 0) {
      setLinks({});
      return;
    }
    let live = true;
    void Promise.all(
      rows.map(async (r) => [r.key, await tradeUrl(prices.league.name, r.name, r.base)] as const),
    ).then(
      (pairs) => {
        if (live) setLinks(Object.fromEntries(pairs));
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [prices, rowsKey]);
  const again = () => {
    uniqueSession.forgetOutcome();
    void start();
  };
  return (
    <section class="unique-items" data-testid="uniques" aria-labelledby="uniques-title">
      <h3 id="uniques-title">Unique items</h3>
      {view.kind === "idle" && (
        <>
          <p data-testid="uniques-intro">{view.text}</p>
          <button
            type="button"
            data-testid="uniques-find"
            disabled={props.fitting}
            onClick={() => void start()}
          >
            {view.button}
          </button>
        </>
      )}
      {view.kind === "running" && (
        <>
          <progress
            class="unique-progress"
            data-testid="uniques-progress"
            aria-label="Measuring unique items"
            max={view.fraction === null ? undefined : 1}
            value={view.fraction === null ? undefined : view.fraction}
          />
          <p role="status" data-testid="uniques-progress-text">
            {view.text}
          </p>
          <button
            type="button"
            class="secondary"
            data-testid="uniques-cancel"
            onClick={() => uniqueSession.cancel()}
          >
            Cancel
          </button>
        </>
      )}
      {(view.kind === "stale" || view.kind === "failed") && (
        <>
          <p role={view.kind === "failed" ? "alert" : "status"} data-testid="uniques-note">
            {view.text}
          </p>
          <button type="button" data-testid="uniques-find" disabled={props.fitting} onClick={again}>
            {view.button}
          </button>
        </>
      )}
      {view.kind === "ready" && (
        <>
          {view.none !== null && <p data-testid="uniques-none">{view.none}</p>}
          {view.groups.map((g) => (
            <Group
              key={g.verdict}
              group={g}
              prices={prices}
              links={links}
              disabled={props.fitting}
              onWear={props.onWear}
            />
          ))}
          {rows.length > 0 && priceState !== "loading" && (
            <p class="unique-summary" data-testid="uniques-prices-note">
              {pricesNote(prices, Date.now())}
            </p>
          )}
          <p class="unique-summary" data-testid="uniques-summary">
            {view.summary}
          </p>
        </>
      )}
      {refused !== "" && (
        <p class="gear-tier-error" role="alert" data-testid="uniques-refused">
          {refused}
        </p>
      )}
    </section>
  );
}
