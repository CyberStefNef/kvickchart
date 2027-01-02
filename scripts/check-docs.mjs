import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { namedExamples, readBlocks, readChartPages, readGuides } from "../apps/site/build/markdown.ts";

/**
 * Type-checks the code in the guides and the package READMEs.
 *
 * A named example is a module that the rest of its page, and other pages, can import. The
 * other TypeScript snippets of a page are checked together as one module. Links are
 * checked when the site is built.
 */

const root = resolve(import.meta.dirname, "..");
const directory = resolve(root, "apps/site/.generated/docs-check");
const files = new Map();
const unnamedSnippets = (text) =>
  [...text.matchAll(/^```(?:tsx?|typescript)[ \t]*\n([\s\S]*?)^```/gm)].map((match) => match[1]);

const guides = [...readGuides(), ...readChartPages(readBlocks())];
let named = 0;
let snippets = 0;
for (const guide of guides) {
  for (const example of namedExamples(guide)) {
    const path = resolve(directory, example.file);
    if (files.has(path)) throw new Error(`${guide.file}: ${example.file} is already used by another example.`);
    files.set(path, example.code);
    named++;
  }
}
const pages = [
  ...guides.map((guide) => ({ name: `page-${guide.path.replaceAll("/", "-")}`, text: guide.body })),
  ...["core", "react", "wasm-renderer"].map((name) => ({
    name: `readme-${name}`,
    text: readFileSync(resolve(root, `packages/${name}/README.md`), "utf8"),
  })),
];
for (const { name, text } of pages) {
  const code = unnamedSnippets(text);
  if (!code.length) continue;
  files.set(resolve(directory, `${name}.tsx`), code.join("\n"));
  snippets += code.length;
}

rmSync(directory, { recursive: true, force: true });
mkdirSync(directory, { recursive: true });
for (const [path, text] of files) writeFileSync(path, text);
writeFileSync(resolve(directory, "tsconfig.json"), JSON.stringify({
  compilerOptions: {
    target: "ES2022",
    module: "ESNext",
    moduleResolution: "bundler",
    moduleDetection: "force",
    jsx: "react-jsx",
    strict: true,
    skipLibCheck: true,
    noEmit: true,
    paths: {
      "@/components/*": [resolve(root, "registry/default/blocks/*")],
      "@kvickchart/react/styles.css": [resolve(root, "packages/react/styles.css")],
    },
  },
}));
const { status } = spawnSync(process.execPath, [resolve(root, "node_modules/typescript/bin/tsc"), "-p", directory, "--pretty"], { stdio: "inherit" });
if (status) process.exitCode = 1;
else console.log(`Checked ${named} named examples and ${snippets} snippets from ${guides.length} guides and 3 package READMEs.`);
