import { buildGraph, type TreeGraph } from "../../src/tree/model";
import { makeTree, type NodeSpec, random } from "./make-tree";

/** Connected random graph: node id 1 is the class start, the others are 10, 11, ... */
export function randomGraph(seed: number, size: number, extraEdges = size): TreeGraph {
  const rand = random(seed);
  const nodes: NodeSpec[] = [{ id: 1, start: [0] }];
  for (let i = 0; i < size; i++) {
    const free = rand() < 0.2;
    nodes.push({ id: 10 + i, free, kind: rand() < 0.2 ? "notable" : "small" });
  }
  const ids = nodes.map((n) => n.id);
  const edges: [number, number][] = [];
  for (let i = 1; i < ids.length; i++) {
    edges.push([ids[Math.floor(rand() * i)] as number, ids[i] as number]);
  }
  for (let k = 0; k < extraEdges; k++) {
    const a = ids[Math.floor(rand() * ids.length)] as number;
    const b = ids[Math.floor(rand() * ids.length)] as number;
    if (a !== b) edges.push([a, b]);
  }
  return buildGraph(makeTree({ nodes, edges }));
}
