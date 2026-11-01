import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
const root = resolve(import.meta.dirname, "..");
const registry = JSON.parse(await readFile(resolve(root, "registry.json"), "utf8"));
const blocks = registry.items.filter(item => item.type === "registry:block");
const out = resolve(root, "apps/site/content/docs/components");
await mkdir(out, { recursive: true });
const entries = [];
for (const item of blocks) {
  const kind = item.name.replace("kvick-chart-", "");
  const source = await readFile(resolve(root, item.files[0].path), "utf8");
  const component = source.match(/export function (\w+)/)[1];
  const special = ["basic", "signals", "remote"].includes(kind);
  entries.push({ kind, title: item.title, component, special });
  const usage = kind === "remote" ? `<${component} url="/data/signal.columns" />` : `<${component} />`;
  const note = kind === "remote" ? "Serve a two-column KVICK001 response. The block handles loading, retry, cancellation, and disposal. See [native streams](/docs/data/wasm-streams) for the wire format."
    : kind === "signals" ? "Set `seriesCount` to try a different number of signals. Replace the generated columns in the copied source with your measurements. Search and isolate signals using the Series control below the plot."
    : kind === "basic" ? "Replace the sample data in the copied source. For a starter that accepts application rows through props, use the [line chart](/docs/components/line)."
    : "Pass `data` as rows or named columns using the fields in the copied source. Edit its `definition` to change field bindings, axes, labels, and mark styling. Keep derived data stable with `useMemo`.";
  const rowType = source.match(/export type \w+Datum = \{([^}]+)\}/)?.[1];
  const fieldHelp = {
    category: "Category ID; match an ID in the declared axis categories.",
    start: "Original start timestamp in epoch milliseconds.", end: "Original end timestamp in epoch milliseconds; null leaves a gap.", lane: "Category lane ID.", state: "Zero-based palette index.",
    position: "Horizontal coordinate.", session: "Vertical category ID.",
    value: ["candlestick", "ohlc"].includes(kind) ? "Closing value." : kind === "boxplot" ? "Median value." : "Measured value.",
    other: "Forecast or comparison value.", open: "Opening value.",
    low: "Lower bound.", high: "Upper bound.", q1: "Lower quartile.", q3: "Upper quartile.", intensity: "Value mapped to the color scale.",
  };
  const fields = rowType ? "\n\n| Field | Type | Meaning |\n| --- | --- | --- |\n" + rowType.trim().split(";").filter(Boolean).map(field => {
    const [name, type] = field.trim().split(":").map(value => value.trim());
    return `| \`${name}\` | \`${type}\` | ${fieldHelp[name] ?? "Value used by the chart definition."} |`;
  }).join("\n") : "";
  const scale = ["radar", "radial"].includes(kind) ? "\nThe sample uses a fixed 0–40 value scale. Change `initialState.axisDomains.y.domain` to match your measurements."
    : kind === "heatmap" ? "\nThe sample uses a 0–100 color scale. Update the definition and color legend together for a different range." : "";
  await writeFile(resolve(out, `${kind}.mdx`), `---\ntitle: ${JSON.stringify(item.title)}\ndescription: ${JSON.stringify(item.description)}\n---\n\n<ChartExample kind="${kind}" />\n\n## Install\n\nRequires [React 19 and a shadcn application](/docs/start/install). The installer copies the chart and its shared UI components into your project.\n\n<RegistryInstall item="${item.name}" />\n\n## Use it\n\n\`\`\`tsx\nimport { ${component} } from "@/components/${item.name}";\n\nexport function Example() {\n  return ${usage};\n}\n\`\`\`\n\n## Add your data\n\n${note}${fields}${scale}\n\n## Customize\n\nPass \`theme="dark"\` when your application is in dark mode. The source is yours to edit; package upgrades do not overwrite it. See [themes and styling](/docs/charts/styling) and [the shared frame](/docs/react/registry).\n\nThe chart supports pointer and keyboard inspection. Focus it and press Enter to explore, P to pin a reading, ? for help, or Shift+Enter for data.\n\n## Source and agent access\n\nThe editor starts with the installed block source. Edit its data, styles, or JSX to update the chart live; use Reset to restore it. Remote examples include a preview wrapper with a sample URL. Copy or download your edited code from the editor. [Download the complete registry item](/r/${item.name}.json) for the block and shared UI. The Markdown version of this page includes the source for agents.\n`);
}
await writeFile(resolve(out, "meta.json"), JSON.stringify({ title: "Chart blocks", pages: ["index", ...entries.filter(e => !e.special).map(e => e.kind), "---Workflows---", ...entries.filter(e => e.special).map(e => e.kind)] }, null, 2));
await writeFile(resolve(out, "index.mdx"), `---\ntitle: Charts\ndescription: Choose a chart, try it, and copy it into your React application.\n---\n\nEvery block includes sample data, light and dark themes, inspection, and the shared UI. Choose a chart below for its editable preview, source, and install command.\n\n<ChartCatalog />\n\n## Which chart should I use?\n\n| Your data | Start with |\n| --- | --- |\n| Values changing over time | [Line](/docs/components/line) or [area](/docs/components/area) |\n| Relationships between two measurements | [Scatter](/docs/components/scatter) |\n| Categories and comparisons | [Grouped bars](/docs/components/grouped) or [horizontal bars](/docs/components/horizontal) |\n| Composition or shares | [Stacked bars](/docs/components/stacked), [percent bars](/docs/components/percent), or [donut](/docs/components/donut) |\n| Schedules, event histories, state durations | [Interval timeline](/docs/components/interval) |\n| Intensity across two dimensions | [Heatmap](/docs/components/heatmap) |\n| Profiles across shared dimensions | [Radar](/docs/components/radar) |\n| Price ranges, distributions, uncertainty | [Candlestick](/docs/components/candlestick), [box plot](/docs/components/boxplot), or [error bars](/docs/components/errorbar) |\n| Hundreds of signals | [Dense signals](/docs/components/signals) |\n| Binary data from a server | [Remote signal](/docs/components/remote) |\n\n## Before you install\n\nThese are React browser components for Tailwind/shadcn applications. See [installation](/docs/start/install) for prerequisites and browser support.\n`);
const imports = entries.map(e => `import ${e.component}Source from "../../../../registry/default/blocks/kvick-chart-${e.kind}.tsx?raw";`).join("\n");
const components = entries.map(e => `const ${e.component} = lazy(() => import("../../../../registry/default/blocks/kvick-chart-${e.kind}").then(module => ({ default: ${e.kind === "remote" ? `(props: { theme?: "light" | "dark" }) => <module.${e.component} {...props} url={sitePath("/examples/signal.columns")} />` : e.kind === "signals" ? `(props: { theme?: "light" | "dark" }) => <module.${e.component} {...props} seriesCount={623} />` : `module.${e.component}`} })));`).join("\n");
await writeFile(resolve(root, "apps/site/src/components/registry-chart-catalog.tsx"), `// Generated by scripts/build-chart-docs.mjs from registry.json and installed source.\nimport { lazy, type ComponentType } from "react";\nimport { sitePath } from "../lib/shared";\n${imports}\n${components}\nexport const chartExamples: { kind: string; title: string; component: ComponentType<{ theme?: "light" | "dark" }>; source: string; special: boolean }[] = [\n${entries.map(e => `  { kind: "${e.kind}", title: ${JSON.stringify(e.title)}, component: ${e.component}, source: ${e.component}Source, special: ${e.special} },`).join("\n")}\n];\nexport const registryCharts = chartExamples.filter(chart => !chart.special);\n`);
console.log(`Generated ${entries.length} chart pages from registry blocks.`);
