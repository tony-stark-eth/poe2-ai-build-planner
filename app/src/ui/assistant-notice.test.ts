import { afterEach, describe, expect, it } from "vitest";
import { assistantNotice, closeAssistantNotice, noticeText, showAssistantNotice } from "./assistant-notice";

afterEach(closeAssistantNotice);

describe("the assistant's notice", () => {
  it("says what changed in plain words, and what a new build is called", () => {
    expect(
      noticeText({
        kind: "changed",
        id: "b1",
        name: "Witch, Raging Spirits",
        rev: 2,
        parts: ["12 nodes added", "3 removed", "level 90 to 100"],
      }),
    ).toBe("The assistant changed 'Witch, Raging Spirits': 12 nodes added, 3 removed, level 90 to 100.");
    expect(noticeText({ kind: "made", id: "b2", name: "Witch", previousId: "b1", rev: null })).toBe(
      "The assistant made a new build: 'Witch'",
    );
  });

  it("stays until it is closed and a newer change replaces it", () => {
    showAssistantNotice({ kind: "changed", id: "b1", name: "A", rev: 1, parts: ["level 1 to 2"] });
    expect(assistantNotice.value?.text).toContain("'A'");
    showAssistantNotice({ kind: "changed", id: "b1", name: "A", rev: 2, parts: ["gear starter to strong"] });
    expect(assistantNotice.value?.change).toMatchObject({ rev: 2 });
    closeAssistantNotice();
    expect(assistantNotice.value).toBeNull();
  });
});
