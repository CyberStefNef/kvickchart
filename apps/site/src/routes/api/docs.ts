import { createFileRoute } from "@tanstack/react-router";
import { docsIndex } from "../../lib/source";
export const Route = createFileRoute("/api/docs")({
  server: { handlers: { GET: () => Response.json(docsIndex()) } },
});
