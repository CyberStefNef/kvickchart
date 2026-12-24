import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { Marked } from "marked";
import { createHighlighter, type Highlighter } from "shiki";
import { homeBody } from "./home.ts";
import {
  expandBlocks, headingId, namedExamples, readApiPages, readBlocks, readGuides, root, sectionsOf, siteUrl,
  type Block, type Page,
} from "./markdown.ts";
import { redirects } from "./redirects.ts";

/**
 * Writes the site into `.generated`: `pages` holds the HTML that Vite bundles, `public`
 * holds files that are copied as they are, and `examples` the modules behind live charts.
 */
const generated = resolve(root, "apps/site/.generated");
export const pagesDir = resolve(generated, "pages");
export const publicDir = resolve(generated, "public");
const repository = "https://github.com/CyberStefNef/kvickchart";

let highlighter: Promise<Highlighter> | undefined;

const escapeHtml = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

function write(directory: string, path: string, text: string) {
  const target = resolve(directory, path);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text);
}

/** Resolves a link between Markdown files and fails if the page or heading is missing. */
function createLinkResolver(pages: readonly Page[]) {
  const byFile = new Map(pages.map((page) => [page.file, page]));
  const headings = new Map(pages.map((page) => [page.file, new Set(sectionsOf(page).map((section) => section.id))]));
  return (from: Page, href: string): { page: Page; hash: string } | undefined => {
    if (/^[a-z]+:/.test(href) || href.startsWith("/")) return undefined;
    const [target, id] = href.split("#");
    const file = target ? posix.join(posix.dirname(from.file), target) : from.file;
    const page = byFile.get(file);
    if (!page) throw new Error(`${from.file}: link to a missing page, ${href}`);
    if (id && !headings.get(file)!.has(id)) throw new Error(`${from.file}: link to a missing heading, ${href}`);
    return { page, hash: id ? `#${id}` : "" };
  };
}

/** The Markdown version of a page, for people and tools that do not want HTML. */
function plainMarkdown(page: Page, blocks: readonly Block[], resolveLink: ReturnType<typeof createLinkResolver>) {
  const body = expandBlocks(page.body, blocks, (block) => block.details)
    .replace(/^```tsx ([\w-]+\.tsx)(?: live)?$/gm, "```tsx\n// $1")
    .replace(/\]\(([^)\s]+)\)/g, (all, href: string) => {
      const link = resolveLink(page, href);
      if (link) return `](${siteUrl}/${link.page.path}index.md${link.hash})`;
      return href.startsWith("/") ? `](${siteUrl}${href})` : all;
    });
  return `# ${page.title}\n\n${page.description}\n\n${body}`;
}

function navigation(current: Page | undefined, guides: readonly Page[], api: readonly Page[], base: string) {
  const link = (page: Page) =>
    `<a href="${base}${page.path}"${page === current ? ' aria-current="page"' : ""}>${escapeHtml(page.title)}</a>`;
  const inApi = current !== undefined && api.includes(current);
  const items = [...guides, api[0]].map((page) => {
    let children = "";
    if (page === current && !inApi) {
      const sections = sectionsOf(page).filter((section) => section.level === 2);
      children = sections.map((section) => `<li><a href="#${section.id}">${escapeHtml(section.title)}</a></li>`).join("");
    } else if (page === api[0] && inApi) {
      children = api.slice(1).map((child) => `<li>${link(child)}</li>`).join("");
    }
    return `<li>${link(page)}${children ? `<ul>${children}</ul>` : ""}</li>`;
  });
  return `<ul>${items.join("")}</ul>`;
}

function documentShell({ title, description, path, base, entry, body, markdown }: {
  title: string; description: string; path: string; base: string; entry: "docs" | "home"; body: string; markdown?: boolean;
}) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${siteUrl}/${path}">
${markdown ? `<link rel="alternate" type="text/markdown" href="${base}${path}index.md">\n` : ""}<link rel="icon" type="image/svg+xml" href="${base}favicon.svg">
<script>
(() => {
  let theme;
  try { theme = localStorage.getItem("kvickchart-theme"); } catch {}
  theme ??= matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.classList.toggle("dark", theme === "dark");
})();
</script>
<script type="module">import "@site/${entry}.ts";</script>
</head>
<body data-base="${base}">
<a class="skip" href="#content">Skip to content</a>
<header class="bar">
<a class="brand" href="${base}">${logo}<span>KvickChart</span></a>
<nav aria-label="Main">
<a href="${base}docs/">Docs</a>
<a href="${base}docs/charts/">Charts</a>
<a href="${repository}">GitHub</a>
</nav>
<button type="button" class="search-button" data-search-open hidden>Search <kbd>/</kbd></button>
<button type="button" class="theme-button" data-theme-toggle hidden aria-label="Switch between light and dark"><svg aria-hidden="true" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6.25" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 1.75a6.25 6.25 0 0 1 0 12.5z" fill="currentColor"/></svg></button>
</header>
${body}
</body>
</html>
`;
}

const logo = `<svg aria-hidden="true" viewBox="0 0 32 32" fill="none"><path d="M3 23.5 10.5 19l5 4L22 9.5 29 15" stroke="currentColor" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/><circle cx="22" cy="9.5" r="3.6" fill="#2f6bff"/></svg>`;

export async function generatePages(base: string): Promise<string[]> {
  const guides = readGuides();
  const api = readApiPages();
  const pages = [...guides, ...api];
  const blocks = readBlocks();
  const resolveLink = createLinkResolver(pages);
  highlighter ??= createHighlighter({
    langs: ["tsx", "ts", "js", "bash", "python"],
    themes: ["github-light", "github-dark"],
  });
  const shiki = await highlighter;
  const highlight = (code: string, lang: string) =>
    shiki.codeToHtml(code.replace(/\n$/, ""), {
      lang: lang || "text",
      themes: { light: "github-light", dark: "github-dark" },
      defaultColor: false,
    });

  for (const directory of ["pages", "examples"]) rmSync(resolve(generated, directory), { recursive: true, force: true });

  const examples = new Map<string, string>();
  for (const page of guides) {
    for (const example of namedExamples(page)) {
      if (examples.has(example.file)) throw new Error(`${page.file}: ${example.file} is used twice.`);
      examples.set(example.file, example.code);
      write(resolve(generated, "examples"), example.file, example.code);
    }
  }
  const shownBlocks = [...guides.find((page) => page.file === "charts.md")!.body.matchAll(/^<!-- block: ([\w-]+) -->$/gm)]
    .map((match) => match[1]);
  const missing = blocks.filter((block) => !shownBlocks.includes(block.kind));
  if (missing.length) throw new Error(`charts.md does not show: ${missing.map((block) => block.kind).join(", ")}`);

  const written: string[] = [];
  const writePage = (path: string, html: string) => {
    write(pagesDir, path, html);
    written.push(resolve(pagesDir, path));
  };

  for (const page of pages) {
    const ids = new Map<string, number>();
    const markdown = new Marked({
      renderer: {
        heading({ tokens, depth, text }) {
          const slug = headingId(text.replaceAll("`", ""));
          const count = ids.get(slug) ?? 0;
          ids.set(slug, count + 1);
          const id = count ? `${slug}-${count}` : slug;
          return `<h${depth} id="${id}"><a href="#${id}">${this.parser.parseInline(tokens)}</a></h${depth}>\n`;
        },
        link({ href, tokens }) {
          const link = resolveLink(page, href);
          const target = link ? `${base}${link.page.path}${link.hash}` : href.startsWith("/") ? `${base}${href.slice(1)}` : href;
          return `<a href="${escapeHtml(target)}">${this.parser.parseInline(tokens)}</a>`;
        },
        table(token) {
          const cells = (row: typeof token.header, tag: string) =>
            row.map((cell) => `<${tag}>${this.parser.parseInline(cell.tokens)}</${tag}>`).join("");
          return `<div class="table-scroll" tabindex="0"><table><thead><tr>${cells(token.header, "th")}</tr></thead><tbody>${
            token.rows.map((row) => `<tr>${cells(row, "td")}</tr>`).join("")}</tbody></table></div>\n`;
        },
        code({ text, lang = "" }) {
          const [language, file, flag] = lang.split(" ");
          const code = `<div class="code">${file ? `<p>${escapeHtml(file)}</p>` : ""}${highlight(text, language)}</div>`;
          if (flag !== "live") return code;
          const themed = /theme = "light"/.test(text) ? " data-themed" : "";
          return `<figure class="example"><div class="live" data-example="${escapeHtml(file)}"${themed}>${waiting}</div>${code}</figure>\n`;
        },
      },
    });
    const body = expandBlocks(page.body, blocks, (block) =>
      `<div class="live" data-block="${block.kind}" data-component="${block.component}">${waiting}</div>\n\n${block.details}`);
    const isApi = api.includes(page);
    const index = pages.indexOf(page);
    const neighbour = (other: Page | undefined, label: string) =>
      other ? `<a href="${base}${other.path}"><span>${label}</span>${escapeHtml(other.title)}</a>` : "<span></span>";
    const nav = navigation(page, guides, api, base);
    writePage(`${page.path}index.html`, documentShell({
      title: `${page.title} — KvickChart`,
      description: page.description,
      path: page.path,
      base,
      entry: "docs",
      markdown: true,
      body: `<div class="docs">
<details class="menu"><summary>${escapeHtml(page.title)}</summary><nav aria-label="Pages">${nav}</nav></details>
<nav class="side" aria-label="Documentation">${nav}</nav>
<main id="content"${isApi ? ' class="api"' : ""}>
<h1>${escapeHtml(page.title)}</h1>
<p class="lead">${escapeHtml(page.description)}</p>
${markdown.parse(body) as string}
<footer>
<nav aria-label="Previous and next page">${neighbour(pages[index - 1], "Previous")}${neighbour(pages[index + 1], "Next")}</nav>
<p><a href="${base}${page.path}index.md">Read as Markdown</a>${isApi ? "" : ` <a href="${repository}/edit/main/docs/guide/${page.file}">Edit this page</a>`}</p>
</footer>
</main>
</div>`,
    }));
    write(publicDir, `${page.path}index.md`, plainMarkdown(page, blocks, resolveLink));
  }

  writePage("index.html", documentShell({
    title: "KvickChart — fast interactive charts for React and Python",
    description: "Interactive charts that stay fast with millions of points. React components and a Python package on one Rust and WebGL renderer.",
    path: "",
    base,
    entry: "home",
    body: homeBody({ base, highlight, charts: sectionsOf(guides[1]) }),
  }));
  writePage("404.html", documentShell({
    title: "Page not found — KvickChart",
    description: "This page does not exist.",
    path: "404.html",
    base,
    entry: "docs",
    body: `<main id="content" class="notice"><h1>Page not found</h1><p>The address may have changed. Start from the <a href="${base}docs/">documentation</a> or the <a href="${base}docs/charts/">chart gallery</a>.</p></main>`,
  }));

  for (const [from, to] of redirects(pages, resolveLink)) {
    const target = `${base}${to}`;
    write(publicDir, `${from}/index.html`, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Moved — KvickChart</title>
<meta http-equiv="refresh" content="0; url=${target}"><link rel="canonical" href="${siteUrl}/${to}">
<meta name="robots" content="noindex"></head><body><p>This page moved to <a href="${target}">${target}</a>.</p></body></html>
`);
  }

  write(publicDir, "favicon.svg", logo.replace("<svg aria-hidden=\"true\"", '<svg xmlns="http://www.w3.org/2000/svg"').replace("currentColor", "#7a8190"));
  write(publicDir, "search.json", JSON.stringify(pages.flatMap((page) => [
    { page: page.title, title: page.title, url: page.path, text: page.description },
    ...sectionsOf(page).map((section) => ({
      page: page.title, title: section.title, url: `${page.path}#${section.id}`, text: section.text.slice(0, 400),
    })),
  ])));
  write(publicDir, "llms.txt", `# KvickChart

> Interactive charts for React and Python that stay fast with millions of points. TypeScript definitions, a Rust renderer in a Web Worker, WebGL2 output. Alpha: check that your installed version matches ${version()}.

## Guides

${guides.map((page) => `- [${page.title}](${siteUrl}/${page.path}index.md): ${page.description}`).join("\n")}

## API

${api.map((page) => `- [${page.title}](${siteUrl}/${page.path}index.md): ${page.description}`).join("\n")}

## Copyable charts

- [Registry](${siteUrl}/r/registry.json): every shadcn block. Each is at ${siteUrl}/r/kvick-chart-line.json, with its source and dependencies.
`);
  write(publicDir, "llms-full.txt", guides.map((page) => plainMarkdown(page, blocks, resolveLink)).join("\n\n---\n\n"));
  return written;
}

const waiting = `<p class="waiting">Loading chart…</p><noscript><p>This chart needs JavaScript.</p></noscript>`;

function version(): string {
  return (JSON.parse(readFileSync(resolve(root, "packages/react/package.json"), "utf8")) as { version: string }).version;
}
