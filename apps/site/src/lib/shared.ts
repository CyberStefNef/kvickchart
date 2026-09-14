export const siteName = "KvickChart";
export const documentationUrl = "https://cyberstefnef.github.io/kvickchart";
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

export function sitePath(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return path.startsWith("/") && !path.startsWith("//") && !(base && (path === base || path.startsWith(`${base}/`))) ? `${base}${path}` : path;
}

export function routePath(path: string): string {
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  return base && path.startsWith(`${base}/`) ? path.slice(base.length) : path;
}
