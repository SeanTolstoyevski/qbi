import { parseDoc } from "./markdown.js";

const rawDocs = import.meta.glob("./docs/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});

function basename(filePath) {
  const parts = filePath.split(/[\\/]/);
  return parts[parts.length - 1] || filePath;
}

export function loadDocs(modules) {
  return Object.entries(modules)
    .sort(([a], [b]) =>
      basename(a).localeCompare(basename(b), undefined, { numeric: true }),
    )
    .map(([filePath, raw]) => {
      const file = basename(filePath);
      const id = file
        .replace(/^\d+[-_]/, "")
        .replace(/\.md$/i, "")
        .toLowerCase();
      const plain = id.replace(/[-_]+/g, " ").trim();
      const fallbackTitle = plain
        ? plain.charAt(0).toUpperCase() + plain.slice(1)
        : "Untitled";
      const { title, html } = parseDoc(raw, fallbackTitle);
      return { id, title, html };
    });
}

export const docs = loadDocs(rawDocs);
