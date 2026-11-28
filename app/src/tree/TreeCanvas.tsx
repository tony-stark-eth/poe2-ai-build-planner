import { useEffect, useRef, useState } from "preact/hooks";
import { mountCanvas } from "./canvas";

/** Placeholder canvas that proves PixiJS runs in the WebView. The tree itself is drawn from M1 on. */
export function TreeCanvas() {
  const host = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"starting" | "ready" | "unavailable">("starting");

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let dispose: (() => void) | undefined;
    let cancelled = false;
    mountCanvas(el)
      .then((d) => {
        if (cancelled) d();
        else {
          dispose = d;
          setState("ready");
        }
      })
      .catch(() => setState("unavailable"));
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, []);

  return <div ref={host} class="canvas-host" data-testid="canvas-host" data-state={state} />;
}
