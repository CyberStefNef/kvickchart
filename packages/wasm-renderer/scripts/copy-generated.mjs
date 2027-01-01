import { copyFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const packageRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sourceDirectory = resolve(packageRoot, "src/generated");
const outputDirectory = resolve(packageRoot, "dist/generated");
const generatedFiles = [
  "kvickchart.d.ts",
  "kvickchart.js",
  "kvickchart_bg.js",
  "kvickchart_first.wasm",
  "kvickchart_rest.wasm",
];

mkdirSync(outputDirectory, { recursive: true });

for (const fileName of generatedFiles) {
  copyFileSync(
    resolve(sourceDirectory, fileName),
    resolve(outputDirectory, fileName),
  );
}
