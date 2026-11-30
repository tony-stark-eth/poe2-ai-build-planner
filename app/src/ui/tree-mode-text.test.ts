import { describe, expect, it } from "vitest";
import { treeModeSentence } from "./tree-mode-text";

describe("the tree mode sentence", () => {
  it("says why there are no numbers, what works and when they come, in two sentences", () => {
    const text = treeModeSentence(null);
    expect(text).toMatch(/does not know this version of the tree yet/);
    expect(text).toMatch(/Planning, search and the export for the game work/);
    expect(text).toMatch(/update of the app, usually within days/);
    expect(text.split(". ").length).toBe(2);
    expect(text).not.toMatch(/Use .* with numbers/);
  });

  it("names the button of an older version that has numbers as a third sentence", () => {
    const text = treeModeSentence("0.5.5");
    expect(text).toMatch(/press "Use 0\.5\.5 with numbers"\.$/);
    expect(text.split(". ").length).toBe(3);
  });
});
