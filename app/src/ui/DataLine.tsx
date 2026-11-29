import { availableSources, chooseVersion, source, status } from "./state";

const number = new Intl.NumberFormat("en-US");

/**
 * What was loaded: counts, version, commit, time, origin. In the Debug panel of a phone the footer already shows the
 * version, so it is left out there (and keeps its test id in one place).
 */
export function DataLine(props: { inDebug?: boolean }) {
  const s = status.value;
  if (s.kind !== "ready") return null;
  const { counts, data } = s;
  return (
    <p class="data-state" data-testid="data-state" data-origin={data.origin}>
      <span data-testid="node-count">{number.format(counts.nodes)}</span> nodes,{" "}
      <span data-testid="edge-count">{number.format(counts.edges)}</span> connections,{" "}
      <span data-testid="class-count">{number.format(counts.classes)}</span> classes. Data{" "}
      <span data-testid={props.inDebug ? undefined : "data-version"}>{data.version}</span> (
      <code data-testid="data-commit">{data.commit.slice(0, 7)}</code>
      ), loaded{" "}
      <time data-testid="data-loaded-at" dateTime={data.loadedAt}>
        {new Date(data.loadedAt).toLocaleString("en-GB")}
      </time>{" "}
      from <span data-testid="data-origin">{data.origin === "network" ? "network" : "stored copy"}</span>.
    </p>
  );
}

/** The footer of a phone: just the version of the data. */
export function DataVersion() {
  const s = status.value;
  if (s.kind !== "ready") return null;
  return (
    <p class="data-version">
      Data <span data-testid="data-version">{s.data.version}</span>
    </p>
  );
}

/** Lets the player choose the game version when the app offers more than one. */
export function VersionSetting() {
  const sources = availableSources();
  if (sources.length < 2 || status.value.kind !== "ready") return null;
  return (
    <label class="version-setting">
      <span>Game version</span>
      <select
        data-testid="version-select"
        value={source.value.version}
        onChange={(e) => void chooseVersion(e.currentTarget.value)}
      >
        {sources.map((s) => (
          <option key={s.version} value={s.version}>
            {s.version}
          </option>
        ))}
      </select>
    </label>
  );
}
