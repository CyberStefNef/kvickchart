import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/** Reads the guides and turns their small extensions into plain Markdown. */

export const root = resolve(import.meta.dirname, "../../..");
const guideDir = resolve(root, "docs/guide");
export const apiDir = resolve(root, "apps/site/.generated/api");
export const siteUrl = "https://kvickchart.com";

/** Navigation order. The first guide is `/docs/`, the others `/docs/<slug>/`. */
export const guideSlugs = [
  "get-started", "charts", "customize", "data", "performance", "python", "build-your-own", "options", "compare", "help",
] as const;
export const apiSlugs = ["index", "react", "core", "wasm-renderer"] as const;

export type Page = {
  /** Source name, which relative links use: `data.md` or `api/react.md`. */
  readonly file: string;
  /** Address below the site root, with a trailing slash. */
  readonly path: string;
  readonly title: string;
  readonly description: string;
  /** What search engines show instead, where the title alone does not say what the page is about. */
  readonly searchTitle?: string;
  readonly searchDescription?: string;
  readonly body: string;
};

function readPage(directory: string, name: string, file: string, path: string): Page {
  const text = readFileSync(resolve(directory, `${name}.md`), "utf8");
  const match = /^---\ntitle: (.+)\ndescription: (.+)\n(?:search-title: (.+)\nsearch-description: (.+)\n)?---\n+/.exec(text);
  if (!match) throw new Error(`${file}: expected a title and a description at the top.`);
  return {
    file, path, title: match[1], description: match[2], searchTitle: match[3], searchDescription: match[4],
    body: text.slice(match[0].length),
  };
}

export function readGuides(): Page[] {
  return guideSlugs.map((slug) =>
    readPage(guideDir, slug, `${slug}.md`, slug === "get-started" ? "docs/" : `docs/${slug}/`));
}

export function readApiPages(): Page[] {
  return apiSlugs.map((slug) =>
    readPage(apiDir, slug, `api/${slug}.md`, slug === "index" ? "docs/api/" : `docs/api/${slug}/`));
}

/** The page of each chart in `charts.md`, in its order. Its address ends like the one of the heading there. */
export function readChartPages(blocks: readonly Block[]): Page[] {
  const { body } = readPage(guideDir, "charts", "charts.md", "docs/charts/");
  return body.split(/^(?=## )/m).flatMap((section) => {
    const [marker, kind] = /^<!-- block: ([\w-]+) -->$/m.exec(section) ?? [];
    if (!marker) return [];
    const slug = headingId(section.split("\n", 1)[0].slice(3));
    const page = readPage(guideDir, `charts/${slug}`, `charts/${slug}.md`, `docs/charts/${slug}/`);
    if (!page.body.includes(marker)) throw new Error(`${page.file}: expected ${marker}.`);
    const { name, code } = blocks.find((block) => block.kind === kind)!;
    return [{ ...page, body: `${page.body}\n## Source\n\n\`\`\`tsx ${name}.tsx\n${code}\`\`\`\n` }];
  });
}
export const isChartPage = (page: Page) => page.file.startsWith("charts/");

export type Example = {
  readonly file: string;
  readonly code: string;
  readonly live: boolean;
};

/**
 * A code block that names a file, such as "tsx first-chart.tsx live", is a module. The
 * site compiles it, so a chart is always drawn by the code next to it. With "show=9-15"
 * the site shows only those lines at first.
 */
export function namedExamples(page: Page): Example[] {
  return [...page.body.matchAll(/^```tsx ([\w-]+\.tsx)( live)?(?: show=\d+-\d+)?\n([\s\S]*?)^```$/gm)]
    .map(([, file, live, code]) => ({ file, code, live: Boolean(live) }));
}

type RegistryItem = {
  readonly name: string;
  readonly type: string;
  readonly files: readonly { readonly path: string }[];
};
export type Block = {
  readonly name: string;
  readonly kind: string;
  /** Name of the component that the block file exports. */
  readonly component: string;
  /** Path of the file in this repository. */
  readonly source: string;
  /** Markdown of the install command. */
  readonly install: string;
  /** What that file contains. */
  readonly code: string;
  /** Markdown of the fields that the chart reads, if it has sample data. */
  readonly table: string;
  /** The same with a link to its source. */
  readonly fields: string;
};

const fieldMeanings: Record<string, string> = {
  category: "ID of a category on the axis",
  session: "ID of a category on the y axis",
  position: "Position on the x axis",
  value: "Value",
  other: "Value of the second series",
  intensity: "Value that sets the color",
  start: "Start, in epoch milliseconds",
  end: "End, in epoch milliseconds",
  lane: "ID of the lane",
  state: "Index of the color",
  open: "Opening price",
  low: "Lowest value",
  high: "Highest value",
  q1: "Lower quartile",
  q3: "Upper quartile",
  forecast: "Most likely value",
  low90: "Lower end of the 90% range",
  high90: "Upper end of the 90% range",
  low50: "Lower end of the 50% range",
  high50: "Upper end of the 50% range",
};
const valueMeanings: Record<string, string> = {
  candlestick: "Closing price", ohlc: "Closing price", boxplot: "Median", errorbar: "Estimate",
};

export function readBlocks(): Block[] {
  const registry = JSON.parse(readFileSync(resolve(root, "registry.json"), "utf8")) as { items: RegistryItem[] };
  return registry.items.filter((item) => item.type === "registry:block").map((item) => {
    const kind = item.name.replace("kvick-chart-", "");
    const source = readFileSync(resolve(root, item.files[0].path), "utf8");
    const component = /export function (\w+)/.exec(source)?.[1];
    if (!component) throw new Error(`${item.name}: no exported component.`);
    const datum = /export type \w+Datum = \{([^}]+)\}/.exec(source)?.[1];
    const fields = datum?.split(/[;\n]/).map((field) => field.trim()).filter(Boolean).map((field) => {
      const [name, type] = field.split(":").map((part) => part.trim());
      const meaning = (name === "value" && valueMeanings[kind]) || fieldMeanings[name];
      if (!meaning) throw new Error(`${item.name}: describe the field "${name}" in build/markdown.ts.`);
      return `| \`${name}\` | \`${type.replaceAll("|", "\\|")}\` | ${meaning} |`;
    });
    const table = fields ? `| Field | Type | Meaning |\n| --- | --- | --- |\n${fields.join("\n")}\n\n` : "";
    return {
      name: item.name,
      kind,
      component,
      source: item.files[0].path,
      install: `\`\`\`bash\nnpx shadcn@latest add ${siteUrl}/r/${item.name}.json\n\`\`\``,
      code: source,
      table,
      fields: `${table}[Source of ${component}](https://github.com/CyberStefNef/kvickchart/blob/main/${item.files[0].path})`,
    };
  });
}

/** Replaces `<!-- block: line -->` with whatever `render` returns for that chart. */
export function expandBlocks(body: string, blocks: readonly Block[], render: (block: Block) => string): string {
  return body.replace(/^<!-- block: ([\w-]+) -->$/gm, (_, kind: string) => {
    const block = blocks.find((candidate) => candidate.kind === kind);
    if (!block) throw new Error(`charts.md: there is no chart block named "${kind}".`);
    return render(block);
  });
}

/** Heading IDs match the ones GitHub makes, so links work in both places. */
function headingId(text: string): string {
  return text.replaceAll("`", "").toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-");
}

/** Numbers the headings of one page that have the same text. */
export function headingIds(): (text: string) => string {
  const seen = new Map<string, number>();
  return (text) => {
    const id = headingId(text);
    const count = seen.get(id) ?? 0;
    seen.set(id, count + 1);
    return count ? `${id}-${count}` : id;
  };
}

export type Section = { readonly level: number; readonly id: string; readonly title: string; readonly text: string };

/** Splits a page into its headings, for navigation, link checks, and search. */
export function sectionsOf(page: Page): Section[] {
  const nextId = headingIds();
  const parts: { level: number; id: string; title: string; text: string }[] = [];
  let fenced = false;
  for (const line of page.body.split("\n")) {
    if (line.startsWith("```")) fenced = !fenced;
    const heading = fenced ? null : /^(#{1,6}) (.+)$/.exec(line);
    if (heading) {
      const title = heading[2].replaceAll("`", "");
      parts.push({ level: heading[1].length, id: nextId(title), title, text: "" });
    } else if (!fenced && !line.startsWith("```")) {
      const text = line.replace(/<!--.*?-->/g, "").replace(/\]\([^)]*\)/g, "").replace(/[`*|[\]]|---/g, "").trim();
      const part = parts.at(-1);
      if (text && part) part.text = `${part.text} ${text}`.trim();
    }
  }
  return parts;
}

/** Plain Markdown version of a page for tools and AI agents. */
export function plainMarkdown(page: Page, blocks: readonly Block[], link: (href: string) => string): string {
  const body = expandBlocks(page.body, blocks, (block) => `${block.install}\n\n${isChartPage(page) ? block.table : block.fields}`.trimEnd())
    .replace(/^```tsx ([\w-]+\.tsx)(?: live)?(?: show=\d+-\d+)?$/gm, "```tsx\n// $1")
    .replace(/\]\(([^)\s]+)\)/g, (_, href: string) => `](${link(href)})`);
  return `# ${page.title}\n\n${page.description}\n\n${body}`;
}

/** What a coding agent has to know first, with its links to the guides rewritten. */
export function agentGuide(link: (file: string) => string): string {
  return readFileSync(resolve(root, "docs/agents.md"), "utf8")
    .replace(/\]\(guide\/([^)\s]+)\)/g, (_, file: string) => `](${link(file)})`);
}
