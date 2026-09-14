import { createFileRoute } from "@tanstack/react-router";
import { docsIndex, documentationOrigin } from "../lib/source";
export const Route = createFileRoute("/llms.txt")({
  server: { handlers: { GET: () => {
    const origin = documentationOrigin;
    const index = docsIndex(origin);
    const lines = ["# KvickChart documentation", "", "> React charts with copyable shadcn blocks and a Rust/WASM renderer.", "", `Package version: ${index.version}`, "", "## Start here", "", `- [Quick start](${index.entrypoints.start}): install and use a chart`, `- [Chart catalog](${index.entrypoints.charts}): all chart families`, `- [Agent guide](${index.entrypoints.agents}): integration workflow and boundaries`, `- [Structured index](${origin}/api/docs): titles, descriptions, and Markdown URLs`, `- [Full documentation](${index.entrypoints.fullText}): all pages with expanded example source`, `- [Registry](${index.entrypoints.registry}): installable source items`, "", "## Pages", "", ...index.pages.map(page => `- [${page.title}](${page.markdown}): ${page.description ?? ""}`)];
    return new Response(lines.join("\n"), { headers: { "Content-Type": "text/plain; charset=utf-8" } });
  } } },
});
