import { documentationUrl } from "./shared";
import quickstartSource from "../examples/registry-quickstart.tsx?raw";
import { liveExamples, type LiveExampleId } from "../live/registry";

const blocks = import.meta.glob("../../../../registry/default/blocks/*.tsx", { query: "?raw", import: "default", eager: true }) as Record<string, string>;

/** Expand interactive islands into the same working source that readers can copy. */
export function expandExamples(raw: string, processed: string, origin: string) {
  let text = processed.replace(/(\]\()\/(?!\/)/g, `$1${origin}/`);
  const included = new Set<string>();
  for (const match of raw.matchAll(/<ChartExample\s+kind="([^"]+)"([^>]*?)\/>/g)) {
    const kind = match[1];
    const name = `kvick-chart-${kind}`;
    const source = match[2].includes('example="quickstart"') ? quickstartSource : Object.entries(blocks).find(([path]) => path.endsWith(`/${name}.tsx`))?.[1];
    if (source && !included.has(name)) {
      included.add(name);
      text += `\n\n## Complete ${kind} example source\n\nInstall with shared UI: ${origin}/r/${name}.json\n\n\`\`\`tsx\n${source.trim()}\n\`\`\`\n`;
    }
  }
  for (const match of raw.matchAll(/<RegistryInstall(?:\s+item="([^"]+)")?\s*\/>/g)) {
    const name = match[1] ?? "kvick-chart-basic";
    text += `\n\nInstall command:\n\n\`\`\`sh\nnpx shadcn@latest add ${origin || documentationUrl}/r/${name}.json\n\`\`\`\n`;
  }
  for (const match of raw.matchAll(/<Live\s+example="([^"]+)"/g)) {
    const spec = liveExamples[match[1] as LiveExampleId];
    if (!spec) continue;
    text += `\n\n## Interactive example: ${spec.title}\n\nDefault React API example. Controls: ${spec.controls.map(control => `${control.label}: ${control.options.map(option => option.label).join(", ")}`).join("; ") || "none"}.\n\n\`\`\`tsx\n${spec.code("react", spec.initial).trim()}\n\`\`\`\n`;
  }
  // Processed MDX retains some component tags. Their functional source is above.
  return text.replace(/<(?:ChartExample|ChartCatalog|RegistryInstall|Live)\b[^>]*\/>/g, "");
}
