export const siteName = "KvickChart";
export const siteDescription =
  "A Rust and WebAssembly chart engine for responsive browser analysis.";
export const docsRoute = "/docs";

export function encodeMarkdownUrl(slugs: readonly string[]): string {
  const segments = [...slugs];
  if (segments.length === 0) {
    segments.push("index.md");
  } else {
    segments[segments.length - 1] += ".md";
  }
  return `/${[...docsRoute.split("/"), ...segments].filter(Boolean).join("/")}`;
}

export function decodeMarkdownUrl(segments: readonly string[]): string[] {
  if (segments.length === 0) {
    return [];
  }
  const decoded = [...segments];
  decoded[decoded.length - 1] = decoded[decoded.length - 1].replace(/\.md$/, "");
  if (decoded.length === 1 && decoded[0] === "index") {
    decoded.pop();
  }
  return decoded;
}
