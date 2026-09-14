import { createFileRoute } from "@tanstack/react-router";
import { PlaygroundRuntime } from "../playground/runtime";
export const Route = createFileRoute("/playground")({
  head: () => ({ meta: [{ name: "robots", content: "noindex" }, { title: "Chart preview" }] }),
  component: PlaygroundRuntime,
});
