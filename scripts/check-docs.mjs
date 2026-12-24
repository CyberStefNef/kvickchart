import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import ts from "typescript";
import { namedExamples, readGuides } from "../apps/site/build/markdown.ts";

/**
 * Type-checks the code in the guides and the package READMEs.
 *
 * A named example is a module that the rest of its page, and other pages, can import. The
 * other TypeScript snippets of a page are checked together as one module. Links are
 * checked when the site is built.
 */

const root = resolve(import.meta.dirname, "..");
const virtualRoot = resolve(root, "apps/site/.docs-check");
const files = new Map();
const unnamedSnippets = (text) =>
  [...text.matchAll(/^```(?:tsx?|typescript)[ \t]*\n([\s\S]*?)^```/gm)].map((match) => match[1]);

const guides = readGuides();
let named = 0;
let snippets = 0;
for (const guide of guides) {
  for (const example of namedExamples(guide)) {
    const path = resolve(virtualRoot, example.file);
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
  files.set(resolve(virtualRoot, `${name}.tsx`), code.join("\n"));
  snippets += code.length;
}

const options = {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  moduleDetection: ts.ModuleDetectionKind.Force,
  jsx: ts.JsxEmit.ReactJSX,
  strict: true,
  skipLibCheck: true,
  noEmit: true,
  baseUrl: root,
  paths: {
    "@/components/ui/kvick-chart": ["registry/default/ui/kvick-chart.tsx"],
    "@/components/*": ["registry/default/blocks/*"],
    "@/lib/utils": ["apps/demo/src/lib/utils.ts"],
  },
};
const host = ts.createCompilerHost(options);
const { fileExists, readFile, directoryExists } = host;
host.readFile = (path) => files.get(resolve(path)) ?? readFile.call(host, path);
host.fileExists = (path) => files.has(resolve(path)) || fileExists.call(host, path);
host.directoryExists = (path) => resolve(path) === virtualRoot || directoryExists.call(host, path);
host.getSourceFile = (path, version) => {
  const text = host.readFile(path);
  return text === undefined ? undefined : ts.createSourceFile(path, text, version, true);
};
const diagnostics = ts.getPreEmitDiagnostics(ts.createProgram([...files.keys()], options, host));
if (diagnostics.length) {
  process.stderr.write(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => root,
    getCanonicalFileName: (file) => file,
    getNewLine: () => "\n",
  }));
  process.exitCode = 1;
} else {
  console.log(`Checked ${named} named examples and ${snippets} snippets from ${guides.length} guides and 3 package READMEs.`);
}
