import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";
import { engineIdNow, loadEngineId } from "../engine/engine-id";
import { POB_MANIFEST } from "../engine/manifest";
import { treeDifferenceSentence } from "../tree/tree-check";
import { APP_VERSION, LICENSE_URL, PROJECT_URL } from "../version";
import { ExternalLink } from "./ExternalLink";
import { McpSettings } from "./McpSettings";
import { graph, source, treeComparison } from "./state";

export const aboutOpen = signal(false);

const TREE_REPO = "grindinggear/poe2-skilltree-export";

const short = (commit: string) => commit.slice(0, 8);

/** Names of the nodes of one side: from the export where it knows the node, else the id. */
function NodeNames({ title, ids, count }: { title: string; ids: readonly number[]; count: number }) {
  const g = graph.value;
  const names = ids.map((id) => {
    const name = g?.nodes.find((n) => n.id === id)?.name;
    return name ? `${name} (${id})` : String(id);
  });
  return (
    <p>
      {title}: {count}. {names.join(", ")}
      {count > names.length ? ", ..." : ""}
    </p>
  );
}

/** Only when the export on screen and the tree PoB2 calculates with differ: the sentence, the counts and some names. */
function TreeCheck() {
  const c = treeComparison.value;
  const sentence = c ? treeDifferenceSentence(c) : undefined;
  if (!c || !sentence) return null;
  return (
    <>
      <dt>Tree check</dt>
      <dd data-testid="about-tree-check">
        {sentence}
        <NodeNames title="Only on screen" ids={c.exportOnly.first} count={c.exportOnly.count} />
        <NodeNames title="Only in Path of Building" ids={c.pobOnly.first} count={c.pobOnly.count} />
      </dd>
    </>
  );
}

/** One place for what the app is made of: its own version, the calculation engine and the tree data. */
export function AboutDialog() {
  const open = aboutOpen.value;
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    else if (!open && el.open) el.close();
  }, [open]);

  const [engineId, setEngineId] = useState<string | null>(engineIdNow());
  useEffect(() => {
    void loadEngineId().then(setEngineId, () => undefined);
  }, []);
  const [view, setView] = useState<"about" | "licences">("about");
  const [licenceText, setLicenceText] = useState<string | null>(null);
  useEffect(() => {
    if (!open) setView("about");
  }, [open]);
  const showLicences = () => {
    setView("licences");
    // a separate chunk: the text is large and only read here
    void import("../legal/third-party-licenses.txt?raw").then(
      (m) => setLicenceText(m.default),
      () => setLicenceText("The licence notices could not be read."),
    );
  };
  const tree = source.value;
  const { repo, commit, upstream, patches } = POB_MANIFEST;
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the Close button and Escape (native to the dialog) are the keyboard ways
    <dialog
      ref={dialog}
      class="about-dialog"
      data-testid="about"
      aria-labelledby="about-title"
      onClose={() => {
        aboutOpen.value = false;
      }}
      // a tap on the dimmed part around the box is a tap on the dialog element itself
      onClick={(e) => {
        if (e.target === e.currentTarget) aboutOpen.value = false;
      }}
    >
      {view === "licences" ? (
        <>
          <h2 id="about-title">Third-party licences</h2>
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: a keyboard user scrolls the long text */}
          <pre class="about-licences" data-testid="about-licences" tabIndex={0}>
            {licenceText ?? "Loading..."}
          </pre>
          <div class="dialog-buttons">
            <button
              type="button"
              class="about-close"
              data-testid="about-licences-back"
              onClick={() => setView("about")}
            >
              Back
            </button>
            <button type="button" class="about-close secondary" onClick={() => (aboutOpen.value = false)}>
              Close
            </button>
          </div>
        </>
      ) : (
        <>
          <h2 id="about-title">
            PoE2 Build Planner <span data-testid="about-version">{APP_VERSION}</span>
          </h2>
          <dl>
            <dt>Numbers come from</dt>
            <dd>
              <ExternalLink href="https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2">
                Path of Building 2
              </ExternalLink>
              , version{" "}
              <ExternalLink href={`https://github.com/${repo}/commit/${commit}`} testId="about-pob-commit">
                {short(commit)}
              </ExternalLink>
              .
              <br />
              Planner engine <span data-testid="about-engine-id">{engineId ?? "..."}</span> (name it in a bug
              report).
              <br />
              Our copy follows the original at{" "}
              <ExternalLink
                href={`https://github.com/${upstream.repo}/commit/${upstream.commit}`}
                testId="about-pob-upstream"
              >
                {short(upstream.commit)}
              </ExternalLink>
              {patches.length === 0
                ? ", with no changes of our own."
                : `, with ${patches.length} small change${patches.length === 1 ? "" : "s"} of our own:`}
              {patches.length > 0 && (
                <ul data-testid="about-patches">
                  {patches.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </dd>
            <dt>Passive tree</dt>
            <dd>
              Version <span data-testid="about-tree-version">{tree.version}</span>, from the tree data
              Grinding Gear Games publishes (
              <ExternalLink
                href={`https://github.com/${TREE_REPO}/commit/${tree.commit}`}
                testId="about-tree-commit"
              >
                {short(tree.commit)}
              </ExternalLink>
              ).
            </dd>
            <dt>Prices</dt>
            <dd data-testid="about-prices">
              Prices of unique items come from{" "}
              <ExternalLink href="https://poe.ninja/poe2/economy" testId="about-prices-link">
                poe.ninja
              </ExternalLink>
              . This project copies them every three hours. The app reads that copy and never contacts
              poe.ninja. Prices are approximate.
            </dd>
            <TreeCheck />
          </dl>
          <p data-testid="about-disclaimer">Not affiliated with or endorsed by Grinding Gear Games.</p>
          <p>
            Every six hours the app asks GitHub whether a newer version exists. Nothing about you or your
            build is sent.
          </p>
          <McpSettings open={open} />
          <p class="about-links">
            <ExternalLink href={PROJECT_URL}>Project page</ExternalLink>
            <ExternalLink href={LICENSE_URL}>Licence</ExternalLink>
            <button
              type="button"
              class="about-link-button"
              data-testid="about-licences-open"
              onClick={showLicences}
            >
              Third-party licences
            </button>
          </p>
          <div class="dialog-buttons">
            <button
              type="button"
              class="about-close"
              data-testid="about-close"
              onClick={() => (aboutOpen.value = false)}
            >
              Close
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
