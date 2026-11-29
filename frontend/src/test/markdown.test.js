import { describe, it, expect } from "vitest";
import { parseDoc, renderMarkdown } from "../markdown.js";

describe("markdown renderer", () => {
  it("extracts the first H1 title and shifts body headings", () => {
    const doc = parseDoc(
      "# Main title\n\n## Section\n\n### Sub\n\n##### Deep\n",
    );
    expect(doc.title).toBe("Main title");
    expect(doc.html).not.toContain("<h1");
    expect(doc.html).toContain("<h4>Section</h4>");
    expect(doc.html).toContain("<h5>Sub</h5>");
    expect(doc.html).toContain("<h6>Deep</h6>");
  });

  it("uses fallback title when no H1 is present and ignores H1 inside code fences", () => {
    const doc = parseDoc("```\n# Not a title\n```\n\nBody text", "Fallback");
    expect(doc.title).toBe("Fallback");
    expect(doc.html).toContain("<pre><code># Not a title</code></pre>");
    expect(doc.html).toContain("<p>Body text</p>");
  });

  it("normalizes CRLF line endings", () => {
    const doc = parseDoc("# Title\r\n\r\nFirst line\r\nsecond line\r\n");
    expect(doc.title).toBe("Title");
    expect(doc.html).toBe("<p>First line second line</p>");
  });

  it("renders tables with scope=col headers", () => {
    const md = [
      "| Key | Action |",
      "| --- | --- |",
      "| <kbd>F1</kbd> | Open Help |",
      "| `Esc` | Close |",
    ].join("\n");
    const html = renderMarkdown(md);
    expect(html).toContain('<table class="table table-sm">');
    expect(html).toContain('<th scope="col">Key</th>');
    expect(html).toContain('<th scope="col">Action</th>');
    expect(html).toContain("<td><kbd>F1</kbd></td>");
    expect(html).toContain("<td><code>Esc</code></td>");
  });

  it("renders unordered lists, ordered lists, blockquotes and hr", () => {
    const md = [
      "- First **bold**",
      "- Second *italic*",
      "",
      "1. Step one",
      "2. Step two",
      "",
      "> Note text",
      "",
      "---",
    ].join("\n");
    const html = renderMarkdown(md);
    expect(html).toContain(
      "<ul><li>First <strong>bold</strong></li><li>Second <em>italic</em></li></ul>",
    );
    expect(html).toContain("<ol><li>Step one</li><li>Step two</li></ol>");
    expect(html).toContain("<blockquote><p>Note text</p></blockquote>");
    expect(html).toContain("<hr>");
  });

  it("preserves literal tags and asterisks inside inline code spans", () => {
    const html = renderMarkdown("Use `<kbd>x</kbd>` and `a*b*c` safely.");
    expect(html).toContain("<code>&lt;kbd&gt;x&lt;/kbd&gt;</code>");
    expect(html).toContain("<code>a*b*c</code>");
  });

  it("allows https, http, and #slug links while escaping HTML and rejecting unsafe schemes", () => {
    const html = renderMarkdown(
      [
        "[Repo](https://example.com/a?b=1&c=2)",
        "[Safety](#clusters-and-safety)",
        "[Bad](javascript:alert(1))",
        '<script>alert("xss")</script>',
        '<kbd onclick="alert(1)">X</kbd>',
      ].join("\n\n"),
    );
    expect(html).toContain(
      '<a href="https://example.com/a?b=1&amp;c=2" rel="noopener noreferrer">Repo</a>',
    );
    expect(html).toContain(
      '<a href="#clusters-and-safety" data-doc-link="clusters-and-safety">Safety</a>',
    );
    expect(html).not.toContain("javascript:");
    expect(html).toContain("<p>Bad</p>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain(
      "&lt;kbd onclick=&quot;alert(1)&quot;&gt;X&lt;/kbd&gt;",
    );
  });
});
