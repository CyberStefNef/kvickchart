import { docs } from "collections/server";
import { loader } from "fumadocs-core/source";
import { lucideIconsPlugin } from "fumadocs-core/source/lucide-icons";

import { expandExamples } from "./docs-text";
import { encodeMarkdownUrl } from "./shared";
import { docsRoute } from "./shared";

export const source = loader({
  source: docs.toFumadocsSource(),
  baseUrl: docsRoute,
  plugins: [lucideIconsPlugin()],
});

// Relative URLs survive static prerendering on any host. A deployment may opt
// into canonical absolute links without baking the temporary build-server URL.
export const packageVersion = import.meta.env.KVICKCHART_PACKAGE_VERSION as string;
export const documentationOrigin = `${(import.meta.env.KVICKCHART_DOCS_ORIGIN ?? "").replace(/\/$/, "")}${import.meta.env.BASE_URL.replace(/\/$/, "")}`;

export async function getLLMText(page: (typeof source)["$inferPage"], origin = documentationOrigin): Promise<string> {
  const [raw, processed] = await Promise.all([page.data.getText("raw"), page.data.getText("processed")]);
  const expanded = expandExamples(raw, processed, origin);
  return `# ${page.data.title}\n\n${page.data.description ?? ""}\n\nPackage version: ${packageVersion}\nPage: ${origin}${page.url}\nMarkdown: ${origin}${encodeMarkdownUrl(page.slugs)}\n\n${expanded}`;
}

// APIs may change between releases until 1.0.
const channel = /^0\.|-/.test(packageVersion) ? "alpha" : "stable";

export function docsIndex(origin = documentationOrigin) {
  return {
    name: "KvickChart", channel, version: packageVersion, framework: "React 19", formatVersion: 1,
    entrypoints: { start: `${origin}/docs/start/your-first-chart.md`, charts: `${origin}/docs/components.md`, agents: `${origin}/docs/start/agents.md`, fullText: `${origin}/llms-full.txt`, registry: `${origin}/r/registry.json` },
    pages: source.getPages().map(page => ({ title: page.data.title, description: page.data.description, url: `${origin}${page.url}`, markdown: `${origin}${encodeMarkdownUrl(page.slugs)}` })).sort((a, b) => a.url.localeCompare(b.url)),
  };
}

export async function documentationData() {
  return {
    pages: Object.fromEntries(source.getPages().map(page => [page.slugs.join("/"), {
      title: page.data.title,
      description: page.data.description ?? "",
      docsPath: page.slugs.join("/"),
      path: page.path,
      markdownUrl: encodeMarkdownUrl(page.slugs),
    }])),
    pageTree: await source.serializePageTree(source.getPageTree()),
  };
}
