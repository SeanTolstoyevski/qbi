import { describe, it, expect } from "vitest";
import { loadDocs, docs } from "../docs.js";

describe("docs loader", () => {
  it("sorts documents numerically, strips prefixes, and falls back to filename title", () => {
    const loaded = loadDocs({
      "./docs/10-extra.md": "Plain content without heading",
      "./docs/02-second.md": "# Second topic\n\nDetails",
      "./docs/01-first.md": "# First topic\n\nIntro",
    });

    expect(loaded.map((d) => d.id)).toEqual(["first", "second", "extra"]);
    expect(loaded.map((d) => d.title)).toEqual([
      "First topic",
      "Second topic",
      "Extra",
    ]);
    expect(loaded[0].html).toContain("<p>Intro</p>");
  });

  it("embeds the built-in markdown documentation files", () => {
    expect(docs.map((d) => d.id)).toEqual(["shortcuts", "clusters-and-safety"]);
    expect(docs[0].title).toBe("Keyboard shortcuts");
    expect(docs[0].html).toContain("<kbd>F1</kbd>");
    expect(docs[1].title).toBe("Clusters & safety");
    expect(docs[1].html).toContain("Independent kubeconfigs");
  });
});
