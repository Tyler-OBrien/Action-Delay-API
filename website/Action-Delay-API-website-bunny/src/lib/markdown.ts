// Turns one of this site's rendered pages into Markdown, for readers that ask for it (Accept: text/markdown or a
// .md address). Only the page's <main> is kept: the navigation, footer, scripts, drawings and form controls say
// nothing an agent needs. It is written for the HTML this site produces, not for the web at large. Pure, so it
// can be unit tested.

const SKIPPED = new Set(["script", "style", "svg", "noscript", "template", "select", "button", "nav", "footer", "form", "iframe", "head"]);
/** Elements that only mean something in a browser: the live-connection line and the "?" that carries a tooltip. */
const BROWSER_ONLY = /\srole="status"|\sid="websocket-conn-status"|\bcursor-help\b/;
const BLOCKS = new Set([
  "p", "div", "section", "article", "header", "main", "aside", "ul", "ol", "dl", "table", "thead", "tbody", "tfoot",
  "figure", "figcaption", "details", "summary", "blockquote", "pre", "caption", "hr",
]);
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", hellip: "…", ndash: "–", mdash: "—" };

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === "#") {
      const code = name[1] === "x" || name[1] === "X" ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });
}

function attribute(attributes: string, name: string): string | null {
  const match = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attributes);
  return match ? decodeEntities(match[1] ?? match[2] ?? "") : null;
}

export interface PageMarkdown {
  title: string;
  description: string;
  markdown: string;
}

/** The page's title, description and main content as Markdown. Links are made absolute against origin. */
export function htmlToMarkdown(html: string, origin: string): PageMarkdown {
  const title = decodeEntities(/<title[^>]*>([\s\S]*?)<\/title>/i.exec(html)?.[1] ?? "").trim();
  const description = attribute(/<meta\s[^>]*name="description"[^>]*>/i.exec(html)?.[0] ?? "", "content") ?? "";
  const start = html.search(/<main[\s>]/i);
  const end = html.lastIndexOf("</main>");
  const body = start >= 0 && end > start ? html.slice(start, end + 7) : html;

  const blocks: string[] = [];
  let current = "";
  let prefix = "";
  let skipping: string | null = null;
  let skipDepth = 0;
  let listDepth = 0;
  let table: string[][] | null = null;
  let row: string[] | null = null;
  let inCell = false;
  const links: (string | null)[] = [];
  const linkStarts: number[] = [];

  const flush = () => {
    const text = current.replace(/\s+/g, " ").trim();
    current = "";
    if (text) blocks.push(prefix + text);
    prefix = "";
  };
  // Inside a table cell or a link, a new block is only a space: both have to stay on one line
  const boundary = () => {
    if (inCell || links.some(Boolean)) current += " ";
    else flush();
  };

  const token = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w:-]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g;
  for (let match = token.exec(body); match; match = token.exec(body)) {
    const [, closing, rawName, attributes, text] = match;
    if (text !== undefined) {
      if (!skipping) current += decodeEntities(text).replace(/([\\`*_[\]])/g, "\\$1");
      continue;
    }
    if (!rawName) continue;
    const name = rawName.toLowerCase();
    if (skipping) {
      if (name === skipping) skipDepth += closing ? -1 : attributes.trimEnd().endsWith("/") ? 0 : 1;
      if (skipDepth === 0) skipping = null;
      continue;
    }
    if (!closing && (SKIPPED.has(name) || BROWSER_ONLY.test(attributes))) {
      if (!attributes.trimEnd().endsWith("/")) {
        skipping = name;
        skipDepth = 1;
      }
      continue;
    }

    if (/^h[1-6]$/.test(name)) {
      flush();
      if (!closing) prefix = `${"#".repeat(Number(name[1]))} `;
    } else if (name === "li") {
      flush();
      if (!closing) prefix = `${"  ".repeat(Math.max(0, listDepth - 1))}- `;
    } else if (name === "ul" || name === "ol") {
      flush();
      listDepth = Math.max(0, listDepth + (closing ? -1 : 1));
    } else if (name === "table") {
      flush();
      if (!closing) table = [];
      else if (table) {
        const rows = table.filter((cells) => cells.length > 0);
        if (rows.length > 0) {
          const width = Math.max(...rows.map((cells) => cells.length));
          const line = (cells: string[]) => `| ${Array.from({ length: width }, (_, i) => (cells[i] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`;
          blocks.push([line(rows[0]), `| ${Array.from({ length: width }, () => "---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n"));
        }
        table = null;
      }
    } else if (name === "tr") {
      if (!closing) row = [];
      else if (row && table) {
        table.push(row);
        row = null;
      }
    } else if (name === "td" || name === "th") {
      if (!closing) {
        current = "";
        inCell = true;
      } else {
        row?.push(current.replace(/\s+/g, " ").trim());
        current = "";
        inCell = false;
      }
    } else if (name === "dt") {
      if (closing) current = `**${current.replace(/\s+/g, " ").trim()}:** `;
      else boundary();
    } else if (name === "dd") {
      if (closing) boundary();
    } else if (name === "small") {
      // The site writes a figure's footnote in <small>, straight after the figure
      current = closing ? `${current.trimEnd()})` : `${current.trimEnd()} (`;
    } else if (name === "span" || name === "time") {
      if (!closing && /[^\s([]$/.test(current)) current += " ";
    } else if (name === "a") {
      if (!closing) {
        const href = attribute(attributes, "href");
        links.push(href);
        if (/[\p{L}\p{N}%)]$/u.test(current)) current += " ";
        if (href) current += "[";
        linkStarts.push(current.length);
      } else {
        const href = links.pop();
        const start = Math.min(linkStarts.pop() ?? 0, current.length);
        if (href) {
          current = current.slice(0, start) + current.slice(start).replace(/\s+/g, " ").trim();
          let url = href;
          try {
            url = new URL(href, origin).toString();
          } catch {
            // an address that can't be read is left as written
          }
          current += `](${url.replace(/\)/g, "%29").replace(/ /g, "%20")})`;
        }
      }
    } else if (name === "strong" || name === "b") {
      current += "**";
    } else if (name === "em" || name === "i") {
      current += "*";
    } else if (name === "code") {
      current += "`";
    } else if (name === "br") {
      current += " ";
    } else if (name === "img") {
      const alt = attribute(attributes, "alt");
      if (alt) current += alt;
    } else if (BLOCKS.has(name)) {
      boundary();
    }
  }
  flush();
  // An empty link is a link around something skipped, such as an icon
  const markdown = blocks.join("\n\n").replace(/\[\s*\]\([^)]*\)/g, "").replace(/\n{3,}/g, "\n\n").trim();
  return { title, description, markdown };
}

function yamlString(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\s+/g, " ")}"`;
}

/** A page as a Markdown document: front matter saying what and where it is, then the content. */
export function markdownDocument(page: PageMarkdown, url: string, agent: { instructions: string; endpoint: string }): string {
  return [
    "---",
    `title: ${yamlString(page.title)}`,
    ...(page.description ? [`description: ${yamlString(page.description)}`] : []),
    `url: ${yamlString(url)}`,
    "agent:",
    `  instructions: ${yamlString(agent.instructions)}`,
    `  endpoint: ${yamlString(agent.endpoint)}`,
    '  method: "GET"',
    "---",
    "",
    page.markdown,
    "",
  ].join("\n");
}

/** Whether a request's Accept header asks for Markdown ahead of HTML. */
export function prefersMarkdown(accept: string | null): boolean {
  if (!accept) return false;
  let markdown = -1;
  let html = -1;
  for (const part of accept.split(",")) {
    const [type, ...parameters] = part.trim().toLowerCase().split(";");
    const q = Number(parameters.map((p) => p.trim()).find((p) => p.startsWith("q="))?.slice(2) ?? 1);
    if (!(q > 0)) continue;
    if (type.trim() === "text/markdown") markdown = Math.max(markdown, q);
    if (type.trim() === "text/html") html = Math.max(html, q);
  }
  return markdown > 0 && markdown >= html;
}
