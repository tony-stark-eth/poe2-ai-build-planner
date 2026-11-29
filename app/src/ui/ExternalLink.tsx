import type { ComponentChildren } from "preact";

/** The Tauri app: the page is not a browser, so a link must go through the opener plugin to reach the system browser. */
export const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** A link to a web page. In a browser it opens a new tab, in the Tauri app (desktop and Android) the system browser. */
export function ExternalLink(props: { href: string; children: ComponentChildren; testId?: string }) {
  return (
    <a
      href={props.href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={props.testId}
      onClick={(e) => {
        if (!inTauri()) return;
        e.preventDefault();
        void import("@tauri-apps/plugin-opener").then((m) => m.openUrl(props.href));
      }}
    >
      {props.children}
    </a>
  );
}
