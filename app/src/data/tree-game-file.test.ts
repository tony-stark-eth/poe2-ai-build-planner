import { describe, expect, it } from "vitest";
import fixture from "../../tests/fixtures/tree.json";
import { parseTreeExport } from "./tree-format";
import { treeGameFile } from "./tree-game-file";

const tree = parseTreeExport(structuredClone(fixture));

describe("treeGameFile", () => {
  it("writes the ascendancy and the passives by their text ids, in the order of the node keys", () => {
    const file = JSON.parse(
      treeGameFile(tree, { name: "Invented", ascendancyId: "Mocker1", nodes: [105, 101] }),
    );
    expect(file).toEqual({
      name: "Invented",
      ascendancy: "Mocker1",
      passives: [
        { id: "plain_a", weapon_set: 0 },
        { id: "plain_b", weapon_set: 0 },
      ],
    });
  });

  it("carries weapon sets, author and description, and leaves the ascendancy out when there is none", () => {
    const file = JSON.parse(
      treeGameFile(tree, {
        name: "",
        ascendancyId: null,
        nodes: [101, 105],
        weaponSets: new Map([[105, 2]]),
        author: "me",
        description: "text",
      }),
    );
    expect(file.name).toBe("Unnamed");
    expect(file).not.toHaveProperty("ascendancy");
    expect(file.author).toBe("me");
    expect(file.description).toBe("text");
    expect(file.passives).toEqual([
      { id: "plain_a", weapon_set: 0 },
      { id: "plain_b", weapon_set: 2 },
    ]);
  });

  it("skips unknown keys and repeated nodes", () => {
    const file = JSON.parse(treeGameFile(tree, { name: "x", ascendancyId: null, nodes: [101, 101, 99999] }));
    expect(file.passives).toEqual([{ id: "plain_a", weapon_set: 0 }]);
  });
});
