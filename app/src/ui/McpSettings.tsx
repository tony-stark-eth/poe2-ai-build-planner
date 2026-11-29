import { useEffect, useState } from "preact/hooks";
import {
  claudeCodeCommand,
  claudeDesktopSettings,
  type McpShell,
  type McpStatus,
  mcpShell,
} from "../tools/mcp-host";

type Which = "code" | "desktop";

/** The part of the About dialog that switches the AI assistant server on; only the desktop app has it. */
export function McpSettings(props: { open: boolean }) {
  const [shell, setShell] = useState<McpShell | null>(null);
  const [status, setStatus] = useState<McpStatus | null>(null);
  const [problem, setProblem] = useState("");
  const [copied, setCopied] = useState<Which | null>(null);

  useEffect(() => {
    if (!props.open) return;
    let alive = true;
    void (async () => {
      try {
        const s = await mcpShell();
        if (!alive || !s) return;
        const st = await s.status();
        if (!alive) return;
        setShell(s);
        setStatus(st);
      } catch {
        // no section when the shell does not answer
      }
    })();
    return () => {
      alive = false;
    };
  }, [props.open]);

  if (!shell || !status?.available) return null;

  const toggle = async (on: boolean) => {
    setProblem("");
    try {
      setStatus(await shell.setEnabled(on));
    } catch (e) {
      setProblem(typeof e === "string" && e ? e : "The setting could not be changed.");
    }
  };
  const copy = async (which: Which) => {
    const text = which === "code" ? claudeCodeCommand(status) : claudeDesktopSettings(status);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(which);
      setTimeout(() => setCopied((c) => (c === which ? null : c)), 2000);
    } catch {
      setProblem("The text could not be copied.");
    }
  };

  return (
    <section class="about-mcp" data-testid="mcp-settings">
      <h3>AI assistants</h3>
      <p class="about-mcp-text">
        An AI assistant on this computer, such as Claude, can read your builds, ask the planner to calculate,
        and make and change builds. Every change is shown and can be undone, and the assistant never deletes a
        build. Off unless you switch it on.
      </p>
      <label class="about-mcp-switch">
        <input
          type="checkbox"
          data-testid="mcp-enabled"
          checked={status.enabled}
          onChange={(e) => void toggle(e.currentTarget.checked)}
        />
        Let AI assistants on this computer use the planner
      </label>
      {problem && (
        <p class="about-mcp-problem" data-testid="mcp-problem" role="alert">
          {problem}
        </p>
      )}
      {status.enabled && status.running && (
        <>
          <p class="about-mcp-text">
            Address: <code data-testid="mcp-address">{`http://127.0.0.1:${status.port}/mcp`}</code>
          </p>
          <div class="about-mcp-buttons">
            <button type="button" data-testid="mcp-copy-code" onClick={() => void copy("code")}>
              {copied === "code" ? "Copied" : "Copy command for Claude Code"}
            </button>
            <button type="button" data-testid="mcp-copy-desktop" onClick={() => void copy("desktop")}>
              {copied === "desktop" ? "Copied" : "Copy settings for Claude Desktop"}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
