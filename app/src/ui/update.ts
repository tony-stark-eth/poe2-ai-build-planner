import { signal } from "@preact/signals";
import { appStore, type KeyValueStore } from "../data/kv";
import { APP_VERSION, PROJECT_URL } from "../version";

// "Is there a newer version": every six hours the app asks GitHub for the latest release and shows a quiet notice with a
// link. It downloads and installs nothing. Every failure (offline, no release yet, rate limit, odd answer) shows nothing.

export const LATEST_RELEASE_URL =
  "https://api.github.com/repos/tony-stark-eth/poe2-ai-build-planner/releases/latest";

export const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

const LAST_CHECK = "update:last-check";
const AVAILABLE = "update:available";
const DISMISSED = "update:dismissed";

export interface Update {
  /** Without the leading "v", as shown to the player. */
  version: string;
  url: string;
}

/** "v1.2.3", "1.2" and "1.2.3.4" give their numbers; anything else (a suffix such as "-beta", empty text) gives null. */
export function parseVersion(text: unknown): number[] | null {
  if (typeof text !== "string") return null;
  const match = /^[vV]?(\d{1,9}(?:\.\d{1,9}){0,3})$/.exec(text.trim());
  return match?.[1] ? match[1].split(".").map(Number) : null;
}

/** By number, missing parts count as 0 (1.2 equals 1.2.0). Negative: a is older, positive: a is newer. */
export function compareVersions(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/**
 * The release of GitHub's answer when it is a published, final release newer than `current`; else null. The link must
 * lead to the project's own pages, so a changed answer cannot send the player elsewhere.
 */
export function newerRelease(json: unknown, current: string = APP_VERSION): Update | null {
  if (typeof json !== "object" || json === null) return null;
  const r = json as Record<string, unknown>;
  if (r.draft === true || r.prerelease === true) return null;
  const latest = parseVersion(r.tag_name);
  const mine = parseVersion(current);
  if (!latest || !mine || compareVersions(latest, mine) <= 0) return null;
  const url = r.html_url;
  if (typeof url !== "string" || !url.startsWith(`${PROJECT_URL}/`)) return null;
  return { version: latest.join("."), url };
}

/** True when there was no check yet, the last one is six hours old, or its time lies in the future (a clock that was set back). */
export function checkDue(lastCheckMs: unknown, nowMs: number): boolean {
  if (typeof lastCheckMs !== "number" || !Number.isFinite(lastCheckMs)) return true;
  return lastCheckMs > nowMs || nowMs - lastCheckMs >= CHECK_EVERY_MS;
}

export interface CheckDeps {
  store: KeyValueStore;
  /** The answer of GitHub as JSON; null for 404 (no release yet). Throws on any other failure (no network, 403 rate limit, 5xx), which keeps the saved notice and the last-check time. */
  fetchLatest: () => Promise<unknown>;
  now: () => number;
  current: string;
}

/**
 * The update to tell the player about, or null. Asks GitHub at most every six hours; between the asks it repeats the last
 * answer, so the notice stays until the player dismisses it or installs the new version. A version the player
 * dismissed does not come back.
 */
export async function checkForUpdate(deps: CheckDeps): Promise<Update | null> {
  try {
    const { store } = deps;
    let found: Update | null;
    if (checkDue(await store.get<number>(LAST_CHECK), deps.now())) {
      found = newerRelease(await deps.fetchLatest(), deps.current);
      await store.put(LAST_CHECK, deps.now());
      await store.put(AVAILABLE, found);
    } else {
      const saved = await store.get<unknown>(AVAILABLE);
      // the saved answer may be older than the version the player installed since
      found = saved
        ? newerRelease({ tag_name: (saved as Update).version, html_url: (saved as Update).url }, deps.current)
        : null;
    }
    if (found && (await store.get<string>(DISMISSED)) === found.version) return null;
    return found;
  } catch {
    return null;
  }
}

export async function dismissUpdate(store: KeyValueStore, update: Update): Promise<void> {
  try {
    await store.put(DISMISSED, update.version);
  } catch {
    // the notice is gone for this session anyway
  }
}

/** The notice on screen; null for none. */
export const updateNotice = signal<Update | null>(null);

async function fetchLatest(): Promise<unknown> {
  const response = await fetch(LATEST_RELEASE_URL);
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return await response.json();
}

/** Starts after the app is up and never waits for the answer. */
export function startUpdateCheck(): void {
  void checkForUpdate({ store: appStore(), fetchLatest, now: Date.now, current: APP_VERSION }).then(
    (update) => {
      updateNotice.value = update;
    },
  );
}

export function dismissNotice(): void {
  const update = updateNotice.peek();
  updateNotice.value = null;
  if (update) void dismissUpdate(appStore(), update);
}
