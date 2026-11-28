import { describe, expect, it } from "vitest";
import { IDS, ix, makeWorld } from "../../tests/helpers/world";
import { allocate, allocateNodes, createBuild, setAscendancy } from "./build";
import { connectTargetsExact } from "./path";
import {
  approximatePlan,
  costOfNodes,
  exactApplies,
  improvePlan,
  pendingTargets,
  requestFor,
  solveExact,
} from "./targets";

const graph = makeWorld();
const at = (...ids: number[]) => ids.map((id) => ix(graph, id));
const ids = (nodes: readonly number[]) =>
  nodes.map((i) => graph.nodes[i]?.id).sort((a, b) => (a ?? 0) - (b ?? 0));

describe("pending targets", () => {
  it("drops nodes that are in the build, start nodes, repeats and unknown nodes", () => {
    const built = allocate(graph, createBuild(0), ix(graph, IDS.b));
    const open = pendingTargets(graph, built, [
      ...at(IDS.a, IDS.notable, IDS.startAlpha, IDS.notable, IDS.keystone),
      9999,
    ]);
    expect(open).toEqual(at(IDS.notable, IDS.keystone));
  });
});

describe("cost of nodes", () => {
  it("counts passive and ascendancy points apart and skips free nodes", () => {
    // 10, 11: passive. 41: ascendancy. 42 is free, 44 is a choice option (free). 71: ascendancy.
    const cost = costOfNodes(graph, at(IDS.a, IDS.b, IDS.ascA, IDS.ascFree, IDS.optionOne, IDS.ascGrant));
    expect(cost).toEqual({ total: 4, passive: 2, ascendancy: 2 });
    expect(costOfNodes(graph, [])).toEqual({ total: 0, passive: 0, ascendancy: 0 });
  });
});

describe("plan for several targets", () => {
  it("connects all targets with the nodes in between and adds up the points", () => {
    const plan = approximatePlan(graph, createBuild(0), at(IDS.notable, IDS.attribute));
    expect(ids(plan?.nodes ?? [])).toEqual([IDS.a, IDS.b, IDS.notable, IDS.attribute]);
    expect(plan).toMatchObject({ cost: 4, passive: 4, ascendancy: 0, exact: false });
  });

  it("charges only what is missing when part of the way is built", () => {
    const built = allocate(graph, createBuild(0), ix(graph, IDS.b));
    const plan = approximatePlan(graph, built, at(IDS.notable, IDS.attribute));
    expect(ids(plan?.nodes ?? [])).toEqual([IDS.notable, IDS.attribute]);
    expect(plan?.cost).toBe(2);
  });

  it("splits the cost between the point pools", () => {
    const state = setAscendancy(
      graph,
      createBuild(0),
      graph.ascendancies.findIndex((a) => a.id === "Alpha1"),
    );
    const plan = approximatePlan(graph, state, at(IDS.ascA, IDS.ascGrant, IDS.notable));
    expect(plan).toMatchObject({ cost: 5, passive: 3, ascendancy: 2 });
  });

  it("is final at once for a single target, and null for none or for one that cannot be reached", () => {
    expect(approximatePlan(graph, createBuild(0), at(IDS.notable))?.exact).toBe(true);
    expect(approximatePlan(graph, createBuild(0), [])).toBeNull();
    // Behind the start of the other class.
    expect(approximatePlan(graph, createBuild(0), at(IDS.notable, IDS.behindBeta))).toBeNull();
  });

  it("takes the exact connection only when it is cheaper", () => {
    const state = createBuild(0);
    const plan = approximatePlan(graph, state, at(IDS.notable, IDS.attribute));
    if (!plan) throw new Error("no plan");
    const exact = connectTargetsExact(graph, state, at(IDS.notable, IDS.attribute));
    expect(improvePlan(graph, plan, exact)).toMatchObject({ cost: plan.cost, exact: true });
    const cheaper = { nodes: at(IDS.notable), cost: 1 };
    expect(improvePlan(graph, plan, cheaper)).toMatchObject({ cost: 1, exact: true, passive: 1 });
    const dearer = { nodes: at(IDS.a, IDS.b, IDS.notable, IDS.attribute, IDS.keystone), cost: 5 };
    const kept = improvePlan(graph, plan, dearer);
    expect(kept.nodes).toBe(plan.nodes);
    expect(kept.exact).toBe(true);
    expect(improvePlan(graph, plan, null).exact).toBe(true);
  });
});

describe("exact search request", () => {
  it("gives what connectTargetsExact gives for the same build", () => {
    const built = allocate(graph, createBuild(0), ix(graph, IDS.a));
    const targets = at(IDS.notable, IDS.attribute, IDS.keystone);
    const viaRequest = solveExact(graph, requestFor(7, built, targets));
    const direct = connectTargetsExact(graph, built, targets);
    expect(viaRequest?.cost).toBe(direct?.cost);
    expect(ids(viaRequest?.nodes ?? [])).toEqual(ids(direct?.nodes ?? []));
    expect(requestFor(7, built, targets).id).toBe(7);
  });

  it("only runs for two to eight open targets", () => {
    expect([0, 1, 2, 8, 9].map(exactApplies)).toEqual([false, false, true, true, false]);
    expect(solveExact(graph, requestFor(1, createBuild(0), at(IDS.notable)))).toBeNull();
  });

  it("ignores the attributes and level of the build it was made from", () => {
    const state = allocateNodes(graph, createBuild(0, 30), at(IDS.a, IDS.b, IDS.notable, IDS.attribute));
    const request = requestFor(2, state, at(IDS.keystone, IDS.free));
    expect(request.allocated).toHaveLength(4);
    expect(solveExact(graph, request)?.cost).toBe(1);
  });
});
