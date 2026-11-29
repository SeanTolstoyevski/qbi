const ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

export function renderInline(text) {
  const tokens = [];
  const stash = (html) => {
    const id = tokens.length;
    tokens.push(html);
    return `\x00T${id}\x00`;
  };

  // Extract inline code spans first so literal <kbd>, *, or [ inside backticks
  // stay untouched.
  let s = String(text).replace(/`([^`\n]+)`/g, (_, code) =>
    stash(`<code>${escapeHtml(code)}</code>`),
  );

  // Allow safe <kbd>...</kbd> tags without attributes.
  s = s.replace(/<kbd>([^<\n]+)<\/kbd>/gi, (_, key) =>
    stash(`<kbd>${escapeHtml(key)}</kbd>`),
  );

  s = escapeHtml(s);

  // Links: only allow http(s) URLs or #slug internal doc anchors.
  // Allow one level of balanced parentheses in URLs (e.g. Wikipedia or js calls).
  s = s.replace(
    /\[([^\]]+)\]\(((?:[^()\s]+|\([^()\s]*\))+)\)/g,
    (_, label, rawHref) => {
      const unescapedHref = rawHref
        .replace(/&amp;/g, "&")
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'");
      if (/^https?:\/\//i.test(unescapedHref)) {
        return stash(
          `<a href="${escapeHtml(unescapedHref)}" rel="noopener noreferrer">${label}</a>`,
        );
      }
      if (/^#[a-z0-9-]+$/i.test(unescapedHref)) {
        const slug = unescapedHref.slice(1).toLowerCase();
        return stash(
          `<a href="${escapeHtml(unescapedHref)}" data-doc-link="${slug}">${label}</a>`,
        );
      }
      return label;
    },
  );

  // Emphasis (**bold** before *italic*). Require non-space boundaries so stray
  // asterisks (like 2 * 3) stay literal.
  s = s.replace(/\*\*(\S(?:.*?\S)?)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/\*(\S(?:[^*]*?\S)?)\*/g, "<em>$1</em>");

  // Restore placeholders (links may wrap bold/italic text, or code/kbd may sit
  // inside links, so restore recursively up to 2 passes).
  for (let pass = 0; pass < 2; pass++) {
    s = s.replace(/\x00T(\d+)\x00/g, (_, i) => tokens[Number(i)]);
  }
  return s;
}

const TABLE_SEP_RE = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const HR_RE = /^\s*(?:-{3,}|\*{3,}|_{3,})\s*$/;
const HEADING_RE = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const UL_RE = /^\s*[-*]\s+(.+)$/;
const OL_RE = /^\s*\d+\.\s+(.+)$/;
const BQ_RE = /^>\s?(.*)$/;

function splitTableRow(line) {
  let trimmed = line.trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((cell) => cell.trim());
}

function isBlockStart(lines, i) {
  const line = lines[i];
  if (line.trim() === "") return true;
  if (line.trimStart().startsWith("```")) return true;
  if (HEADING_RE.test(line)) return true;
  if (HR_RE.test(line)) return true;
  if (BQ_RE.test(line)) return true;
  if (UL_RE.test(line)) return true;
  if (OL_RE.test(line)) return true;
  if (
    line.includes("|") &&
    i + 1 < lines.length &&
    TABLE_SEP_RE.test(lines[i + 1])
  ) {
    return true;
  }
  return false;
}

export function renderMarkdown(md, { headingOffset = 2 } = {}) {
  const normalized = String(md).replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];

    if (line.trim() === "") {
      i += 1;
      continue;
    }

    // Fenced code block
    if (line.trimStart().startsWith("```")) {
      const codeLines = [];
      i += 1;
      while (i < lines.length && !lines[i].trimStart().startsWith("```")) {
        codeLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length) i += 1; // consume closing fence
      out.push(`<pre><code>${escapeHtml(codeLines.join("\n"))}</code></pre>`);
      continue;
    }

    // Heading
    const headingMatch = line.match(HEADING_RE);
    if (headingMatch) {
      const level = Math.min(6, headingMatch[1].length + headingOffset);
      out.push(`<h${level}>${renderInline(headingMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // Horizontal rule
    if (HR_RE.test(line)) {
      out.push("<hr>");
      i += 1;
      continue;
    }

    // Blockquote
    if (BQ_RE.test(line)) {
      const bqLines = [];
      while (i < lines.length) {
        const m = lines[i].match(BQ_RE);
        if (!m) break;
        bqLines.push(m[1]);
        i += 1;
      }
      const inner = bqLines
        .join("\n")
        .split(/\n{2,}/)
        .map((p) => `<p>${renderInline(p.replace(/\n/g, " ").trim())}</p>`)
        .join("");
      out.push(`<blockquote>${inner}</blockquote>`);
      continue;
    }

    // Table
    if (
      line.includes("|") &&
      i + 1 < lines.length &&
      TABLE_SEP_RE.test(lines[i + 1])
    ) {
      const headers = splitTableRow(line);
      i += 2; // skip header and separator
      const rows = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        lines[i].includes("|")
      ) {
        rows.push(splitTableRow(lines[i]));
        i += 1;
      }
      const ths = headers
        .map((h) => `<th scope="col">${renderInline(h)}</th>`)
        .join("");
      const trs = rows
        .map((cells) => {
          const tds = headers
            .map((_, idx) => `<td>${renderInline(cells[idx] ?? "")}</td>`)
            .join("");
          return `<tr>${tds}</tr>`;
        })
        .join("");
      out.push(
        `<div class="table-responsive"><table class="table table-sm"><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`,
      );
      continue;
    }

    // Unordered list
    if (UL_RE.test(line)) {
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(UL_RE);
        if (!m) break;
        items.push(`<li>${renderInline(m[1].trim())}</li>`);
        i += 1;
      }
      out.push(`<ul>${items.join("")}</ul>`);
      continue;
    }

    // Ordered list
    if (OL_RE.test(line)) {
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(OL_RE);
        if (!m) break;
        items.push(`<li>${renderInline(m[1].trim())}</li>`);
        i += 1;
      }
      out.push(`<ol>${items.join("")}</ol>`);
      continue;
    }

    // Paragraph
    const paraLines = [];
    while (i < lines.length && !isBlockStart(lines, i)) {
      paraLines.push(lines[i].trim());
      i += 1;
    }
    if (paraLines.length > 0) {
      out.push(`<p>${renderInline(paraLines.join(" "))}</p>`);
    } else {
      // Defensive advance if an unexpected line matched nothing
      i += 1;
    }
  }

  return out.join("\n");
}

export function parseDoc(raw, fallbackTitle = "") {
  const normalized = String(raw).replace(/\r\n?/g, "\n");
  const lines = normalized.split("\n");
  let title = fallbackTitle;
  let inFence = false;
  let titleIdx = -1;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.trimStart().startsWith("```")) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    if (line.trim() === "") continue;
    const m = line.match(/^#\s+(.+?)\s*#*\s*$/);
    if (m) {
      title = m[1].trim();
      titleIdx = i;
      break;
    }
  }

  const bodyLines =
    titleIdx >= 0
      ? [...lines.slice(0, titleIdx), ...lines.slice(titleIdx + 1)]
      : lines;

  return {
    title,
    html: renderMarkdown(bodyLines.join("\n"), { headingOffset: 2 }),
  };
}
