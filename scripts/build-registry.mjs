import { mkdir, readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const registry = JSON.parse(await readFile(resolve(root, "registry.json"), "utf8"));
const { version } = JSON.parse(await readFile(resolve(root, "packages/react/package.json"), "utf8"));
for (const item of registry.items) {
  item.dependencies = item.dependencies?.map(dependency => dependency === "@kvickchart/react" ? `@kvickchart/react@${version}` : dependency);
}
const output = resolve(root, "apps/site/.generated/public/r");
await mkdir(output, { recursive: true });

// Bundle local dependencies into each downloadable item. This keeps the output
// portable across hosts without turning a bare local name into a shadcn dependency.
function collect(name, visiting = new Set()) {
  if (visiting.has(name)) throw new Error(`Circular registry dependency: ${name}`);
  const item = registry.items.find(item => item.name === name);
  if (!item) throw new Error(`Unknown registry item: ${name}`);
  const next = new Set([...visiting, name]);
  return [...(item.registryDependencies ?? []).flatMap(dependency => collect(dependency, next)), item];
}

for (const item of registry.items) {
  const sources = collect(item.name);
  const files = [...new Map(sources.flatMap(source => source.files ?? []).map(file => [file.target ?? file.path, file])).values()];
  const result = {
    ...item,
    $schema: "https://ui.shadcn.com/schema/registry-item.json",
    registryDependencies: [],
    dependencies: [...new Set(sources.flatMap(source => source.dependencies ?? []))],
    files: await Promise.all(files.map(async file => ({ ...file, content: await readFile(resolve(root, file.path), "utf8") }))),
  };
  await writeFile(resolve(output, `${item.name}.json`), `${JSON.stringify(result, null, 2)}\n`);
}
await writeFile(resolve(output, "registry.json"), `${JSON.stringify(registry, null, 2)}\n`);
console.log(`Built ${registry.items.length} portable registry items.`);

// Small public sample for the complete remote-source starter. No API credentials
// or service is needed to try the binary ingestion path from a fresh checkout.
const length = 720;
const header = Buffer.from(JSON.stringify({ columns: [{ length }, { length }], metadata: { label: "Example signal" } }));
const prefix = Buffer.alloc(12);
prefix.write("KVICK001");
prefix.writeUInt32LE(header.length, 8);
const parts = [prefix, header];
for (let column = 0; column < 2; column++) {
  const frame = Buffer.alloc(12 + length * 8);
  frame.writeUInt32LE(column, 0);
  frame.writeUInt32LE(length, 4);
  frame.writeUInt32LE(length, 8);
  for (let index = 0; index < length; index++) {
    frame.writeDoubleLE(column === 0 ? Date.UTC(2026, 0, 1) + index * 1000 : 40 + Math.sin(index / 20) * 8, 12 + index * 8);
  }
  parts.push(frame);
}
const end = Buffer.alloc(20);
end.writeUInt32LE(0xffffffff);
end.writeBigUInt64LE(BigInt(length * 2), 12);
parts.push(end);
await mkdir(resolve(root, "apps/site/.generated/public/examples"), { recursive: true });
await writeFile(resolve(root, "apps/site/.generated/public/examples/signal.columns"), Buffer.concat(parts));
