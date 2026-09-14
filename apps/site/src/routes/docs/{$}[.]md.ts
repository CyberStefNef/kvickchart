import { createFileRoute } from "@tanstack/react-router";

import { decodeMarkdownUrl } from "../../lib/shared";
import { getLLMText, source } from "../../lib/source";

export const Route = createFileRoute("/docs/{$}.md")({
  server: {
    handlers: {
      GET: async ({ params }) => {
        const slugs = decodeMarkdownUrl(params._splat?.split("/").filter(Boolean) ?? []);
        const page = source.getPage(slugs.length ? slugs : ["start", "overview"]);
        if (!page) {
          return new Response("Documentation page not found.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
        }
        return new Response(await getLLMText(page), {
          headers: { "Content-Type": "text/markdown; charset=utf-8" },
        });
      },
    },
  },
});
