import { describe, expect, it } from "vitest";
import { cratesFromMetadata, formatNotices, sortEntries } from "./licenses.mjs";

// Invented input only.
const entry = (name, version, license = "MIT", text = "") => ({ name, version, license, source: "", text });

describe("sortEntries", () => {
  it("sorts by name, then version, in code-point order whatever the input order", () => {
    const sorted = sortEntries([
      entry("b", "1.0.0"),
      entry("B", "1.0.0"),
      entry("a", "2.0.0"),
      entry("a", "10.0.0"),
      entry("a", "1.0.0"),
    ]);
    expect(sorted.map((e) => `${e.name}@${e.version}`)).toEqual([
      "B@1.0.0",
      "a@1.0.0",
      "a@10.0.0",
      "a@2.0.0",
      "b@1.0.0",
    ]);
  });

  it("does not change its input", () => {
    const input = [entry("b", "1"), entry("a", "1")];
    sortEntries(input);
    expect(input[0]?.name).toBe("b");
  });
});

describe("formatNotices", () => {
  const input = {
    fixed: [entry("Zed", "1", "MIT", "Zed text")],
    npm: [entry("pkg-b", "2.0.0", "ISC", "B text"), entry("pkg-a", "1.0.0", "MIT", "A text")],
    crates: [entry("crate-z", "0.1.0", "MIT OR Apache-2.0"), entry("crate-a", "0.2.0", "MIT")],
  };

  it("lists each part sorted and counts the packages and crates", () => {
    const text = formatNotices(input);
    expect(text).toContain("# npm packages (2)");
    expect(text).toContain("# Rust crates of the desktop and phone shell (2)");
    expect(text.indexOf("pkg-a 1.0.0")).toBeLessThan(text.indexOf("pkg-b 2.0.0"));
    expect(text.indexOf("crate-a 0.2.0 - MIT")).toBeLessThan(
      text.indexOf("crate-z 0.1.0 - MIT OR Apache-2.0"),
    );
  });

  it("gives the same bytes for the same input in another order, with no date and no path", () => {
    const reversed = {
      fixed: input.fixed,
      npm: [...input.npm].reverse(),
      crates: [...input.crates].reverse(),
    };
    expect(formatNotices(reversed)).toBe(formatNotices(input));
    expect(formatNotices(input)).not.toMatch(/\d{4}-\d{2}-\d{2}|\/home\/|[A-Z]:\\/);
  });
});

describe("cratesFromMetadata", () => {
  const pkg = (id, name, license) => ({
    id,
    name,
    version: "1.0.0",
    license,
    repository: `https://example.test/${name}`,
  });
  const meta = {
    packages: [
      pkg("root", "root", "MIT"),
      pkg("a", "a", "MIT"),
      pkg("b", "b", "ISC"),
      pkg("dev", "dev", "MIT"),
      pkg("build", "build", "MIT"),
      pkg("deep", "deep", "Apache-2.0"),
    ],
    resolve: {
      root: "root",
      nodes: [
        {
          id: "root",
          deps: [
            { pkg: "a", dep_kinds: [{ kind: null }] },
            { pkg: "dev", dep_kinds: [{ kind: "dev" }] },
            { pkg: "build", dep_kinds: [{ kind: "build" }] },
            { pkg: "b", dep_kinds: [{ kind: "build" }, { kind: null }] },
          ],
        },
        { id: "a", deps: [{ pkg: "deep", dep_kinds: [{ kind: null }] }] },
      ],
    },
  };

  it("takes the normal dependencies and what they need, without the root, dev and build ones", () => {
    expect(
      cratesFromMetadata(meta)
        .map((c) => c.name)
        .sort(),
    ).toEqual(["a", "b", "deep"]);
  });
});
