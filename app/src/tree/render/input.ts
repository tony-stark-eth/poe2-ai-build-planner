/**
 * Pointer input on the tree canvas: drag to pan, wheel zoom at the cursor, two-finger pinch,
 * hover for mice, tap or click. Taps and hovers are reported with the node under the pointer
 * (found through the hit grid), never through per-sprite events.
 */
import { pan, pinch, wheelFactor, zoomAt } from "./camera";
import { MOUSE_HIT_RADIUS_PX, TOUCH_HIT_RADIUS_PX, type TreeScene } from "./scene";

export type PointerKind = "mouse" | "touch";

export interface InputHandlers {
  /** Mouse moved over the canvas; node is -1 when nothing is under it. */
  hover(node: number, x: number, y: number): void;
  /** A click or a tap that did not move. */
  tap(node: number, kind: PointerKind, x: number, y: number, shift: boolean): void;
  /** Secondary click (right button) on a node: look at it without changing the build. */
  select?(node: number): void;
  /** The camera was moved by the user. */
  moved(): void;
}

/** Movement in CSS pixels after which a press becomes a drag. */
export const DRAG_THRESHOLD = { mouse: 4, touch: 10 } as const;

interface Press {
  x: number;
  y: number;
  startX: number;
  startY: number;
}

export function kindOf(e: PointerEvent): PointerKind {
  return e.pointerType === "touch" ? "touch" : "mouse";
}

export const hitRadiusPx = (kind: PointerKind): number =>
  kind === "touch" ? TOUCH_HIT_RADIUS_PX : MOUSE_HIT_RADIUS_PX;

/** Attaches the listeners; returns a function that removes them. */
export function attachInput(scene: TreeScene, handlers: InputHandlers): () => void {
  const el = scene.canvas;
  const presses = new Map<number, Press>();
  let dragging = false;
  let gesture = false;

  const local = (e: PointerEvent | WheelEvent) => {
    const r = el.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const down = (e: PointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    el.setPointerCapture?.(e.pointerId);
    const p = local(e);
    presses.set(e.pointerId, { x: p.x, y: p.y, startX: p.x, startY: p.y });
    if (presses.size === 1) {
      dragging = false;
      gesture = false;
    } else gesture = true;
  };

  const move = (e: PointerEvent) => {
    const p = local(e);
    const press = presses.get(e.pointerId);
    if (!press) {
      if (e.pointerType !== "touch" && presses.size === 0) {
        handlers.hover(scene.hitTest(p.x, p.y, hitRadiusPx("mouse")), p.x, p.y);
      }
      return;
    }
    if (presses.size === 1) {
      const kind = kindOf(e);
      if (!dragging && Math.hypot(p.x - press.startX, p.y - press.startY) > DRAG_THRESHOLD[kind]) {
        dragging = true;
      }
      if (dragging) {
        scene.setCamera(pan(scene.camera, p.x - press.x, p.y - press.y));
        handlers.moved();
      }
      press.x = p.x;
      press.y = p.y;
      return;
    }
    const [a, b] = [...presses.entries()];
    if (!a || !b) return;
    const other = a[0] === e.pointerId ? b[1] : a[1];
    const before = { ax: press.x, ay: press.y, bx: other.x, by: other.y };
    const after = { ax: p.x, ay: p.y, bx: other.x, by: other.y };
    press.x = p.x;
    press.y = p.y;
    scene.setCamera(pinch(scene.camera, before, after));
    handlers.moved();
  };

  const up = (e: PointerEvent) => {
    const press = presses.get(e.pointerId);
    if (!press) return;
    presses.delete(e.pointerId);
    if (presses.size === 0 && !dragging && !gesture) {
      const p = local(e);
      const kind = kindOf(e);
      handlers.tap(scene.hitTest(p.x, p.y, hitRadiusPx(kind)), kind, p.x, p.y, e.shiftKey);
    }
    if (presses.size === 0) {
      dragging = false;
      gesture = false;
    }
  };

  const cancel = (e: PointerEvent) => {
    presses.delete(e.pointerId);
    if (presses.size === 0) {
      dragging = false;
      gesture = false;
    }
  };

  const leave = (e: PointerEvent) => {
    if (e.pointerType !== "touch" && presses.size === 0) handlers.hover(-1, 0, 0);
  };

  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    const p = local(e);
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    scene.setCamera(zoomAt(scene.camera, p.x, p.y, wheelFactor(delta)));
    handlers.moved();
  };

  el.addEventListener("pointerdown", down);
  el.addEventListener("pointermove", move);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", cancel);
  el.addEventListener("pointerleave", leave);
  el.addEventListener("wheel", wheel, { passive: false });
  const block = (e: MouseEvent) => {
    e.preventDefault();
    const p = local(e as PointerEvent);
    handlers.select?.(scene.hitTest(p.x, p.y, hitRadiusPx("mouse")));
  };
  el.addEventListener("contextmenu", block);
  return () => {
    el.removeEventListener("pointerdown", down);
    el.removeEventListener("pointermove", move);
    el.removeEventListener("pointerup", up);
    el.removeEventListener("pointercancel", cancel);
    el.removeEventListener("pointerleave", leave);
    el.removeEventListener("wheel", wheel);
    el.removeEventListener("contextmenu", block);
  };
}
