import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, posix, resolve } from "node:path";
import { Marked } from "marked";
import { createHighlighter, type Highlighter } from "shiki";
import { iconSvg, mark } from "./brand.ts";
import { codeThemes } from "./code-theme.ts";
import { homeBody } from "./home.ts";
import {
  agentGuide, expandBlocks, headingIds, isChartPage, namedExamples, plainMarkdown, readApiPages, readBlocks, readChartPages,
  readGuides, root, sectionsOf, siteUrl,
  type Page,
} from "./markdown.ts";
import { redirects } from "./redirects.ts";
import { describePlace, describeProject, searchEngineFiles } from "./search-engines.ts";

/**
 * Writes the site into `.generated`: `pages` holds the HTML that Vite bundles, `public`
 * holds files copied as-is, and `examples` holds the modules behind live charts.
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

/** Pages to look something up in. The others are meant to be read in order. */
const lookUp = ["options.md", "compare.md", "help.md"];

function navigation(current: Page | undefined, guides: readonly Page[], charts: readonly Page[], api: readonly Page[]) {
  const inApi = current !== undefined && api.includes(current);
  const linkClass = (active: boolean) =>
    `block py-1 ${active ? "font-semibold text-foreground" : "text-muted-foreground transition-colors hover:text-foreground"}`;
  const nested = (items: string) => `<ul class="mt-0.5 mb-2 border-l border-border pl-3.5 text-[13.5px]">${items}</ul>`;
  const item = (page: Page, inside = "") =>
    `<li><a href="/${page.path}"${page === current ? ' aria-current="page"' : ""} class="${linkClass(page === current)}">${escapeHtml(page.title)}</a>${inside}</li>`;
  const withSections = (page: Page) => {
    if (page.file === "charts.md" && current && charts.includes(current)) return item(page, nested(charts.map((chart) => item(chart)).join("")));
    const sections = page === current ? sectionsOf(page).filter((section) => section.level === 2) : [];
    return item(page, sections.length ? nested(sections.map((section) =>
      `<li><a href="#${section.id}" data-toc-link class="block py-0.5 text-muted-foreground transition-colors hover:text-foreground">${escapeHtml(section.title)}</a></li>`).join("")) : "");
  };
  const group = (items: string) => `<ul class="space-y-0.5 border-border not-first:mt-5 not-first:border-t not-first:pt-5">${items}</ul>`;
  return `<div class="text-[15px]">
${group(guides.filter((page) => !lookUp.includes(page.file)).map(withSections).join(""))}
${group(guides.filter((page) => lookUp.includes(page.file)).map(withSections).join("") + item(api[0], inApi ? nested(api.slice(1).map((page) => item(page)).join("")) : ""))}
</div>`;
}

function documentShell({ title, description, path, entry, body, markdown, about, hidden }: {
  title: string; description: string; path: string; entry: "docs" | "home"; body: string; markdown?: boolean;
  /** Structured data for search engines. */
  about?: object;
  /** Keeps the page out of search results. */
  hidden?: boolean;
}) {
  const activeNav = (prefix: string) =>
    path.startsWith(prefix) ? "font-medium text-foreground" : "text-muted-foreground transition-colors hover:text-foreground";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
${hidden ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${siteUrl}/${path}">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="KvickChart">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:url" content="${siteUrl}/${path}">
<meta property="og:image" content="${siteUrl}/social.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="A measured line that opens into the bands of a forecast">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#f6e6b9">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#0d1b26">
${markdown ? `<link rel="alternate" type="text/markdown" href="/${path}index.md">\n` : ""}<link rel="icon" type="image/svg+xml" href="/favicon.svg">
<script>
(() => {
  let theme;
  try { theme = localStorage.getItem("kvickchart-theme"); } catch {}
  theme ??= matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  document.documentElement.classList.toggle("dark", theme === "dark");
})();
</script>
${about ? `<script type="application/ld+json">${JSON.stringify(about).replaceAll("<", "\\u003c")}</script>\n` : ""}<script type="module">import "@site/${entry}.ts";</script>
</head>
<body class="min-h-screen bg-background text-foreground antialiased">
<a href="#content" class="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-4 focus:z-[60] focus:rounded-md focus:bg-foreground focus:px-3 focus:py-1.5 focus:text-sm focus:font-medium focus:text-surface">Skip to content</a>
<header class="sticky top-0 z-50 h-14 border-b border-foreground/10 bg-hero">
<div class="mx-auto flex h-full max-w-7xl items-center gap-4 px-4 sm:gap-6 sm:px-6 lg:px-8">
<a href="/" class="inline-flex items-center gap-2 font-display text-xl font-bold tracking-[-0.035em] text-foreground">${mark("size-7 shrink-0")}<span class="hidden min-[360px]:inline">KvickChart</span></a>
<nav aria-label="Main" class="flex items-center gap-4 text-sm sm:gap-5">
<a href="/docs/" class="${path.startsWith("docs/") && !path.startsWith("docs/charts/") && !path.startsWith("docs/api/") ? "font-medium text-foreground" : "text-muted-foreground transition-colors hover:text-foreground"}">Docs</a>
<a href="/docs/charts/" class="${activeNav("docs/charts/")}">Charts</a>
<a href="/docs/api/" class="hidden sm:inline ${activeNav("docs/api/")}">API</a>
<a href="${repository}" class="hidden min-[430px]:inline text-muted-foreground transition-colors hover:text-foreground">GitHub</a>
</nav>
<div class="ml-auto flex items-center gap-1.5">
<button type="button" data-search-open hidden class="inline-flex items-center gap-3 rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-muted-foreground transition-colors hover:border-foreground/30 hover:text-foreground sm:px-3">
<span>Search</span>
<kbd class="hidden rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground sm:inline">/</kbd>
</button>
<button type="button" data-theme-toggle hidden aria-label="Switch between light and dark" class="inline-flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
<svg aria-hidden="true" viewBox="0 0 16 16" class="size-4"><circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M8 2a6 6 0 0 1 0 12z" fill="currentColor"/></svg>
</button>
</div>
</div>
</header>
${body}
</body>
</html>
`;
}

export async function generatePages(): Promise<string[]> {
  const guides = readGuides();
  const api = readApiPages();
  const blocks = readBlocks();
  const charts = readChartPages(blocks);
  const pages = [...guides, ...charts, ...api];
  const resolveLink = createLinkResolver(pages);
  const markdownLink = (page: Page) => (href: string) => {
    const link = resolveLink(page, href);
    if (link) return `${siteUrl}/${link.page.path}index.md${link.hash}`;
    return href.startsWith("/") ? `${siteUrl}${href}` : href;
  };
  highlighter ??= createHighlighter({
    langs: ["tsx", "ts", "js", "css", "bash", "python"],
    themes: [codeThemes.light, codeThemes.dark],
  });
  const shiki = await highlighter;
  const codeBox = (label: string, code: string, lang: string) => {
    const html = shiki.codeToHtml(code.replace(/\n$/, ""), {
      lang: lang || "text",
      themes: { light: "kvick-light", dark: "kvick-dark" },
      defaultColor: false,
    });
    return `<div class="code overflow-hidden rounded-lg border border-border bg-muted [&_pre]:overflow-x-auto [&_pre]:p-4 [&_pre]:font-mono [&_pre]:text-[13px] [&_pre]:leading-relaxed"><div class="code-bar">${label}</div>${html}</div>`;
  };

  // Pages that were renamed or deleted must not stay behind in "public/docs".
  for (const directory of ["pages", "examples", "public/docs"]) rmSync(resolve(generated, directory), { recursive: true, force: true });

  const examples = new Map<string, string>();
  for (const page of guides) {
    for (const example of namedExamples(page)) {
      if (examples.has(example.file)) throw new Error(`${page.file}: ${example.file} is used twice.`);
      examples.set(example.file, example.code);
      write(resolve(generated, "examples"), example.file, example.code);
    }
  }
  const chartsGuide = guides.find((page) => page.file === "charts.md")!;
  const shownBlocks = [...chartsGuide.body.matchAll(/^<!-- block: ([\w-]+) -->$/gm)]
    .map((match) => match[1]);
  // The basic frame is a starting point without data, so there is nothing to show.
  const missing = blocks.filter((block) => block.kind !== "basic" && !shownBlocks.includes(block.kind));
  if (missing.length) throw new Error(`charts.md does not show: ${missing.map((block) => block.kind).join(", ")}`);

  const written: string[] = [];
  const writePage = (path: string, html: string) => {
    write(pagesDir, path, html);
    written.push(resolve(pagesDir, path));
  };

  for (const page of pages) {
    const nextId = headingIds();
    const markdown = new Marked({
      renderer: {
        heading({ tokens, depth, text }) {
          const id = nextId(text);
          const styles = depth === 2
            ? "mt-16 font-display text-2xl font-bold leading-snug tracking-[-0.025em] text-foreground first:mt-0"
            : depth === 3
              ? "mt-8 font-display text-lg font-semibold leading-snug tracking-[-0.015em] text-foreground break-words"
              : "mt-6 text-base font-semibold text-foreground";
          return `<h${depth} id="${id}" class="${styles}"><a href="#${id}" class="group inline-flex items-baseline gap-1.5 hover:text-brand">${this.parser.parseInline(tokens)}<span aria-hidden="true" class="font-normal text-muted-foreground/0 transition-colors group-hover:text-muted-foreground">#</span></a></h${depth}>\n`;
        },
        paragraph({ tokens }) {
          return `<p class="mt-3 max-w-[62ch] text-base leading-relaxed text-foreground/90">${this.parser.parseInline(tokens)}</p>\n`;
        },
        list(token) {
          const tag = token.ordered ? "ol" : "ul";
          const listStyle = token.ordered
            ? "mt-4 max-w-[62ch] list-decimal space-y-1.5 pl-5 text-base leading-relaxed text-foreground/90 marker:text-muted-foreground"
            : "mt-4 max-w-[62ch] list-disc space-y-1.5 pl-5 text-base leading-relaxed text-foreground/90 marker:text-brand/70";
          const items = token.items.map((item) => `<li>${this.parser.parse(item.tokens).replace(/^<p[^>]*>([\s\S]*)<\/p>\n?$/, "$1")}</li>`).join("");
          return `<${tag} class="${listStyle}">${items}</${tag}>\n`;
        },
        codespan({ text }) {
          return `<code class="rounded bg-muted px-1.5 py-0.5 font-mono text-[0.84em] text-foreground break-words">${escapeHtml(text)}</code>`;
        },
        link({ href, tokens }) {
          const link = resolveLink(page, href);
          const target = link ? `/${link.page.path}${link.hash}` : href;
          return `<a href="${escapeHtml(target)}" class="font-medium text-link underline decoration-link/35 underline-offset-[3px] transition-colors hover:decoration-link [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-link">${this.parser.parseInline(tokens)}</a>`;
        },
        table(token) {
          const headerCells = token.header.map((cell) =>
            `<th class="border-b border-border py-2.5 pr-6 text-left text-xs font-semibold text-muted-foreground">${this.parser.parseInline(cell.tokens)}</th>`,
          ).join("");
          const bodyRows = token.rows.map((row) =>
            `<tr class="border-b border-border/70 last:border-b-0">${row.map((cell, index) =>
              `<td class="py-2.5 pr-6 align-top text-sm leading-relaxed text-foreground/90 ${index === 0 ? "min-w-32 [&_code]:whitespace-nowrap" : ""}">${this.parser.parseInline(cell.tokens)}</td>`,
            ).join("")}</tr>`,
          ).join("");
          return `<div class="mt-5 overflow-x-auto border-t-2 border-foreground" tabindex="0"><table class="w-full border-collapse text-left"><thead><tr>${headerCells}</tr></thead><tbody>${bodyRows}</tbody></table></div>\n`;
        },
        code({ text, lang = "" }) {
          const [language, file, ...flags] = lang.split(" ");
          const label = file ?? { bash: "Terminal", python: "Python", ts: "TypeScript", js: "JavaScript", css: "CSS" }[language] ?? "";
          const box = (code: string) => codeBox(label, code, language);
          if (!flags.includes("live")) return `<div class="mt-4 max-w-3xl">${box(text)}</div>\n`;

          // A finished chart follows the page and brings its own padding. Bare parts do neither.
          const finished = /<KvickChart/.test(text);
          const live = `<div class="live relative min-h-60 min-w-0 overflow-hidden rounded-lg border border-border bg-surface ${
            finished ? "" : "light p-4 text-xs leading-snug text-foreground"
          }" data-example="${escapeHtml(file)}">${waiting}</div>`;
          const show = flags.find((flag) => flag.startsWith("show="))?.slice(5).split("-").map(Number);
          if (!show) return `<div class="example whole mt-5 grid gap-5">${box(text)}${live}</div>\n`;
          const lines = text.split("\n").slice(show[0] - 1, show[1]);
          const indent = Math.min(...lines.filter(Boolean).map((line) => line.search(/\S/)));
          return `<div class="example mt-5 grid gap-5">
<div class="min-w-0">${box(lines.map((line) => line.slice(indent)).join("\n"))}
<details class="mt-2"><summary class="w-fit cursor-pointer text-sm text-muted-foreground hover:text-foreground">Whole file</summary><div class="mt-2">${box(text)}</div></details></div>
${live}
</div>\n`;
        },
      },
    });
    const body = expandBlocks(page.body, blocks, (block) => {
      const minHeight = block.kind === "signals" ? "min-h-[27.5rem]" : "min-h-[25rem]";
      const live = `<div class="live relative mt-4 ${minHeight}" data-block="${block.kind}" data-component="${block.component}">${waiting}</div>\n\n${block.install}`;
      if (isChartPage(page)) return `${live}\n\n${block.table}`.trimEnd();
      return `${live}\n\n<details class="mt-3"><summary class="w-fit cursor-pointer text-sm text-muted-foreground hover:text-foreground">Fields and source</summary>\n\n${block.fields}\n\n</details>`;
    });
    let html = markdown.parse(body) as string;
    if (page.file === "charts.md") {
      // One card per chart, so that two fit side by side.
      const [intro, ...cards] = html.split(/(?=<h2 )/);
      html = `${intro}<div class="cards">${cards.map((card) => `<section>${card}</section>`).join("")}</div>`;
    }
    const isApi = api.includes(page);
    const group = [guides, charts].find((candidate) => candidate.includes(page));
    const next = group?.[group.indexOf(page) + 1];
    const nav = navigation(page, guides, charts, api);
    const parents = page === guides[0] ? [] : [guides[0], ...(isChartPage(page) ? [chartsGuide] : isApi && page !== api[0] ? [api[0]] : [])];

    writePage(`${page.path}index.html`, documentShell({
      title: `${page.searchTitle ?? page.title} — KvickChart`,
      description: page.searchDescription ?? page.description,
      path: page.path,
      entry: "docs",
      markdown: true,
      about: parents.length ? describePlace(siteUrl, parents, page) : undefined,
      body: `<div class="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
<details class="menu sticky top-14 z-40 -mx-4 border-b border-border bg-background/95 backdrop-blur-md sm:-mx-6 lg:hidden">
<summary class="cursor-pointer list-none px-4 py-3 text-sm font-semibold text-foreground sm:px-6 flex items-center justify-between"><span>${escapeHtml(page.title)}</span><span class="text-xs font-normal text-muted-foreground">Menu</span></summary>
<nav aria-label="Pages" class="max-h-[65vh] overflow-y-auto border-t border-border px-4 py-4 sm:px-6">${nav}</nav>
</details>
<div class="grid gap-14 lg:grid-cols-[12rem_minmax(0,1fr)]">
<aside class="hidden lg:block">
<nav aria-label="Documentation" class="sticky top-14 max-h-[calc(100vh-3.5rem)] overflow-y-auto pt-12 pb-8 pr-2">${nav}</nav>
</aside>
<main id="content" class="min-w-0 pt-8 pb-20 lg:pt-11">
<div class="border-b-2 border-foreground pb-6">
${isChartPage(page) ? `<p class="mb-2 text-sm"><a href="/${chartsGuide.path}" class="font-medium text-link underline-offset-4 hover:underline">All charts</a></p>\n` : ""}<h1 class="font-display text-4xl font-bold leading-[1.05] tracking-[-0.035em] text-foreground text-balance sm:text-5xl">${escapeHtml(page.title)}</h1>
<p class="mt-3 max-w-[52ch] text-lg leading-relaxed text-muted-foreground">${escapeHtml(page.description)}</p>
</div>
<div class="mt-10">
${html}</div>
<footer class="mt-20 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-4 border-t border-border pt-5">
${next ? `<a href="/${next.path}" class="font-semibold text-link underline-offset-4 hover:underline">Next: ${escapeHtml(next.title)}</a>` : "<span></span>"}
<p class="flex flex-wrap gap-5 text-sm text-muted-foreground"><a href="/${page.path}index.md" class="underline-offset-4 hover:text-foreground hover:underline">Read as Markdown</a>${isApi ? "" : `<a href="${repository}/edit/main/docs/guide/${page.file}" class="underline-offset-4 hover:text-foreground hover:underline">Edit this page</a>`}</p>
</footer>
</main>
</div>
</div>`,
    }));
    write(publicDir, `${page.path}index.md`, plainMarkdown(page, blocks, markdownLink(page)));
  }

  // A chart has its own page, except the one that is only an example.
  const chartPath = (id: string) => charts.find((page) => page.path === `${chartsGuide.path}${id}/`)?.path ?? `${chartsGuide.path}#${id}`;
  const description = "Open-source chart library for React and Python that stays smooth with millions of points. Drawn with Rust, WebAssembly, and WebGL2. MIT License.";
  writePage("index.html", documentShell({
    title: "KvickChart — React and Python charts for millions of points",
    description,
    path: "",
    entry: "home",
    about: describeProject(siteUrl, repository, description),
    body: homeBody({ repository, codeBox, charts: sectionsOf(chartsGuide), chartPath }),
  }));
  writePage("404.html", documentShell({
    title: "Page not found — KvickChart",
    description: "This page does not exist.",
    path: "404.html",
    entry: "docs",
    hidden: true,
    body: `<main id="content" class="mx-auto max-w-2xl px-4 py-24 sm:px-6"><h1 class="font-display text-3xl font-bold tracking-tight text-foreground">Page not found</h1><p class="mt-3 text-base text-muted-foreground">The address may have changed. Start from the <a href="/docs/" class="font-medium text-link underline underline-offset-4">documentation</a> or the <a href="/docs/charts/" class="font-medium text-link underline underline-offset-4">charts</a>.</p></main>`,
  }));

  for (const [from, to] of redirects(pages, resolveLink)) {
    const target = `/${to}`;
    write(publicDir, `${from}/index.html`, `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Moved — KvickChart</title>
<meta http-equiv="refresh" content="0; url=${target}"><link rel="canonical" href="${siteUrl}/${to}"></head><body><p>This page moved to <a href="${target}">${target}</a>.</p></body></html>
`);
  }

  for (const [file, text] of Object.entries(searchEngineFiles(siteUrl, ["", ...pages.map((page) => page.path)]))) write(publicDir, file, text);
  write(publicDir, "favicon.svg", iconSvg);
  copyFileSync(resolve(root, "docs/images/social.png"), resolve(publicDir, "social.png"));
  write(publicDir, "search.json", JSON.stringify([...guides, ...api].flatMap((page) => [
    { page: page.title, title: page.title, url: page.path, text: page.description },
    ...sectionsOf(page).map((section) => ({
      page: page.title, title: section.title, url: page === chartsGuide ? chartPath(section.id) : `${page.path}#${section.id}`,
      text: section.text.slice(0, 400),
    })),
  ])));
  const markdownUrl = (page: Page) => `${siteUrl}/${page.path}index.md`;
  const list = (items: readonly Page[]) => items.map((page) => `- [${page.title}](${markdownUrl(page)}): ${page.description}`).join("\n");
  const introduction = agentGuide(markdownLink(guides[0]));
  write(publicDir, "llms.txt", `${introduction}
## Documentation for version ${version()}

${list(guides)}
- [All guides in one file](${siteUrl}/llms-full.txt)

## Charts

${list(charts)}

## API

${list(api)}

## Copyable charts

- [Registry](${siteUrl}/r/registry.json): every chart type as a file to copy. The source of one is in its own file, such as ${siteUrl}/r/kvick-chart-line.json.
`);
  write(publicDir, "llms-full.txt", [introduction, ...guides.map((page) => plainMarkdown(page, blocks, markdownLink(page)))].join("\n\n---\n\n"));
  return written;
}

const waiting = `<p class="p-4 text-sm text-muted-foreground">Loading chart…</p><noscript><p class="p-4 text-sm text-muted-foreground">This chart needs JavaScript.</p></noscript>`;

function version(): string {
  return (JSON.parse(readFileSync(resolve(root, "packages/react/package.json"), "utf8")) as { version: string }).version;
}
