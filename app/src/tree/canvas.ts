// The CSP of the Tauri shell forbids eval; this build of PixiJS compiles its shaders without it.
import "pixi.js/unsafe-eval";
import { Application, Graphics } from "pixi.js";

/** Starts a PixiJS application in `host`, draws a ring, and returns a function that tears it down. */
export async function mountCanvas(host: HTMLElement): Promise<() => void> {
  const app = new Application();
  await app.init({ width: 240, height: 120, background: "#14161b", antialias: true });
  host.appendChild(app.canvas);
  const ring = new Graphics().circle(120, 60, 28).stroke({ width: 4, color: 0xc9a227 });
  app.stage.addChild(ring);
  return () => app.destroy(true);
}
