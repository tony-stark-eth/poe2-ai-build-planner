/**
 * Which atlas frame and icon a node uses, and how large it is drawn. The atlas keys are those of
 * the export's `frame.json` and `skills.json` (see the format notes in tree-format.ts).
 */
import type { GraphNode } from "../model";
import { NodeLook } from "./states";

export type Shape =
  | "small"
  | "notable"
  | "keystone"
  | "jewel"
  | "ascSmall"
  | "ascNotable"
  | "ascStart"
  | "classStart";

/** Drawn radius in tree units per shape. Matches the frame sizes of export 0.5.5 (sheet scale 0.5). */
export const RADIUS: Readonly<Record<Shape, number>> = {
  small: 51,
  notable: 76,
  keystone: 109,
  jewel: 76,
  ascSmall: 80,
  ascNotable: 103,
  ascStart: 45,
  classStart: 150,
};

/** The shape of a node, or null when the node is not drawn (masteries, placeholders). */
export function shapeOf(node: GraphNode): Shape | null {
  if (node.name === "" || node.kind === "mastery") return null;
  if (node.kind === "classStart") return "classStart";
  if (node.ascendancyStart) return "ascStart";
  const asc = node.ascendancy >= 0;
  switch (node.kind) {
    case "keystone":
      return "keystone";
    case "jewelSocket":
      return "jewel";
    case "notable":
      return asc ? "ascNotable" : "notable";
    default:
      return asc ? "ascSmall" : "small";
  }
}

type FrameState = "Unallocated" | "CanAllocate" | "Allocated";

function frameState(look: NodeLook): FrameState {
  if (look === NodeLook.allocated || look === NodeLook.remove) return "Allocated";
  if (look === NodeLook.add || look === NodeLook.canAllocate) return "CanAllocate";
  return "Unallocated";
}

/** Key in `frame.json`, or null when the shape has no frame there (class starts). */
export function frameKey(shape: Shape, look: NodeLook): string | null {
  const s = frameState(look);
  switch (shape) {
    case "small":
      return s === "Allocated"
        ? "frame:PSSkillFrameActive"
        : s === "CanAllocate"
          ? "frame:PSSkillFrameHighlighted"
          : "frame:PSSkillFrame";
    case "notable":
      return `frame:NotableFrame${s}`;
    case "keystone":
      return `frame:KeystoneFrame${s}`;
    case "jewel":
      return `frame:JewelFrame${s}`;
    case "ascSmall":
      return `frame:AscendancyFrameNormal${s}`;
    case "ascNotable":
      return `frame:AscendancyFrameNotable${s}`;
    case "ascStart":
      return "frame:AscendancyStartNode";
    case "classStart":
      return null;
  }
}

/** Keys in `skills.json` to try, best first. Empty when the shape has no icon. */
export function iconKeys(shape: Shape, icon: string): string[] {
  if (icon === "") return [];
  switch (shape) {
    case "keystone":
      return [`keystoneActive:${icon}`];
    case "notable":
    case "ascNotable":
      return [`notableActive:${icon}`, `normalActive:${icon}`];
    case "small":
    case "ascSmall":
      return [`normalActive:${icon}`, `notableActive:${icon}`];
    default:
      return [];
  }
}

/** Tint for the icon: full colour when owned or about to be, darker otherwise. */
export function iconTint(look: NodeLook): number {
  if (look === NodeLook.remove) return 0xff9a8f;
  if (look === NodeLook.allocated || look === NodeLook.add) return 0xffffff;
  return 0x7a7a7a;
}

/** Colours for the plain shapes drawn when no atlas is available, per look. */
export const SHAPE_COLORS: Readonly<Record<NodeLook, number>> = {
  [NodeLook.normal]: 0x6b6658,
  [NodeLook.canAllocate]: 0x9a9480,
  [NodeLook.add]: 0x7cc4ff,
  [NodeLook.allocated]: 0xe2b850,
  [NodeLook.remove]: 0xe0685a,
};
