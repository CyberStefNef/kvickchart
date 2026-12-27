import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { columnsResponse } from "../packages/react/src/server.ts";

const root = resolve(import.meta.dirname, "..");
const registry = JSON.parse(await readFile(resolve(root, "registry.json"), "utf8"));
const { version } = JSON.parse(await readFile(resolve(root, "packages/react/package.json"), "utf8"));
for (const item of registry.items) {
  item.dependencies = item.dependencies?.map(dependency => dependency === "@kvickchart/react" ? `@kvickchart/react@${version}` : dependency);
}
const output = resolve(root, "apps/site/.generated/public/r");
await mkdir(output, { recursive: true });

for (const item of registry.items) {
  const result = {
    ...item,
    $schema: "https://ui.shadcn.com/schema/registry-item.json",
    files: await Promise.all(item.files.map(async file => ({ ...file, content: await readFile(resolve(root, file.path), "utf8") }))),
  };
  await writeFile(resolve(output, `${item.name}.json`), `${JSON.stringify(result, null, 2)}\n`);
}
await writeFile(resolve(output, "registry.json"), `${JSON.stringify(registry, null, 2)}\n`);
console.log(`Built ${registry.items.length} portable registry items.`);

// Small public sample for the complete remote-source starter. No API credentials
// or service is needed to try the binary ingestion path from a fresh checkout.
const indexes = Array.from({ length: 720 }, (_, index) => index);
const signal = columnsResponse({
  time: indexes.map((index) => Date.UTC(2026, 0, 1) + index * 1000),
  value: indexes.map((index) => 40 + Math.sin(index / 20) * 8),
}, { metadata: { label: "Example signal" } });
await mkdir(resolve(root, "apps/site/.generated/public/examples"), { recursive: true });
await writeFile(resolve(root, "apps/site/.generated/public/examples/signal.columns"), new Uint8Array(await signal.arrayBuffer()));
