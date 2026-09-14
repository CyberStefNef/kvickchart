import { createFileRoute } from "@tanstack/react-router";
import { documentationData } from "../../lib/source";

export const Route = createFileRoute("/api/docs-data.json")({
  server: { handlers: { GET: async () => Response.json(await documentationData()) } },
});
