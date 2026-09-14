import { readFileSync, readdirSync } from "node:fs";
import { resolve, relative, dirname, extname } from "node:path";
import ts from "typescript";

const root = resolve(import.meta.dirname, "..");
const docs = resolve(root, "apps/site/content/docs");
const virtualRoot = resolve(root, "apps/site/.docs-check");
const files = new Map();
let readmeCount = 0;
const pages = new Set();
const guides = [];
function walk(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = resolve(directory, entry.name);
    if (entry.isDirectory()) walk(path);
    else if (entry.name.endsWith(".mdx")) {
      const slug = relative(docs, path).replace(/\.mdx$/, "").replace(/\/index$/, "");
      pages.add(slug);
      if (!slug.startsWith("api/")) guides.push({ path, slug, text: readFileSync(path, "utf8") });
    }
  }
}
walk(docs);
const fences = (text) => [...text.matchAll(/^```(?:tsx?|typescript)\s*\n([\s\S]*?)^```/gm)].map((match) => match[1]);
const firstChart = readFileSync(resolve(root, "apps/site/src/examples/first-chart.tsx"), "utf8");
const firstGuide = guides.find((page) => page.slug === "start/headless");
if (fences(firstGuide.text)[0]?.trim() !== firstChart.trim()) {
  throw new Error("The quick-start code and its running example differ.");
}
files.set(resolve(virtualRoot, "first-chart.tsx"), firstChart);
const quickstart = readFileSync(resolve(root, "apps/site/src/examples/registry-quickstart.tsx"), "utf8");
if (fences(guides.find(page => page.slug === "start/your-first-chart").text)[0]?.trim() !== quickstart.trim()) {
  throw new Error("The registry quick-start code and preview differ.");
}
for (const guide of guides) {
  for (const [, target] of guide.text.matchAll(/\]\(\/docs(?:\/([^\s)#]+))?(?:#[^)]*)?\)/g)) {
    if (target && !pages.has(target)) throw new Error(`${guide.slug}: missing /docs/${target}`);
  }
  const code = fences(guide.text).join("\n\n");
  if (code && guide !== firstGuide) files.set(resolve(virtualRoot, `${guide.slug.replaceAll("/", "-")}.tsx`), code);
}
for (const name of ["core", "react", "wasm-renderer"]) {
  const code = fences(readFileSync(resolve(root, `packages/${name}/README.md`), "utf8")).join("\n\n");
  if (code) {
    files.set(resolve(virtualRoot, `readme-${name}.tsx`), code);
    readmeCount++;
  }
}
const home = readFileSync(resolve(root, "apps/site/src/examples/home-playground.tsx"), "utf8");
files.set(resolve(virtualRoot, "homepage.tsx"), home);
const generatorPath = resolve(root, "apps/site/src/live/code.ts");
function generatorModuleUrl(path) {
  const compiled = ts.transpileModule(readFileSync(path, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    transformers: {
      after: [(context) => (source) => ts.visitEachChild(source, (node) => {
        if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
          const specifier = node.moduleSpecifier.text;
          const dependency = specifier.startsWith(".")
            ? generatorModuleUrl(resolve(dirname(path), extname(specifier) ? specifier : `${specifier}.ts`))
            : import.meta.resolve(specifier);
          return context.factory.updateImportDeclaration(
            node, node.modifiers, node.importClause,
            context.factory.createStringLiteral(dependency), node.attributes,
          );
        }
        return node;
      }, context)],
    },
  }).outputText;
  return `data:text/javascript;base64,${Buffer.from(compiled).toString("base64")}`;
}
const { exampleCode } = await import(generatorModuleUrl(generatorPath));
// Read the actual control options so a newly added option is checked automatically.
const registryPath = resolve(root, "apps/site/src/live/registry.ts");
const registrySource = ts.createSourceFile(registryPath, readFileSync(registryPath, "utf8"), ts.ScriptTarget.Latest, true);
if (registrySource.parseDiagnostics.length) throw new Error("Invalid live example registry syntax.");
let examples;
registrySource.forEachChild((statement) => {
  if (!ts.isVariableStatement(statement)) return;
  for (const declaration of statement.declarationList.declarations) {
    if (declaration.name.getText(registrySource) !== "liveExamples") continue;
    examples = declaration.initializer.expression ?? declaration.initializer;
  }
});
for (const guide of guides) {
  for (const [, id] of guide.text.matchAll(/<Live\s+example="([^"]+)"/g)) {
    if (!examples.properties.some((entry) => entry.name.text === id)) {
      throw new Error(`${guide.slug}: unknown live example ${id}`);
    }
  }
}
const literalObject = (node) => Object.fromEntries(node.properties.map((property) => [property.name.text, property.initializer.text]));
let liveCount = 0;
for (const entry of examples.properties) {
  const name = entry.name.text;
  const properties = entry.initializer.properties;
  const initial = literalObject(properties.find((property) => property.name.text === "initial").initializer);
  const controls = properties.find((property) => property.name.text === "controls").initializer;
  let states = [initial];
  for (const control of controls.elements) {
    const prop = control.properties.find((property) => property.name.text === "prop").initializer.text;
    const options = control.properties.find((property) => property.name.text === "options").initializer.arguments[0];
    states = states.flatMap((state) => Object.keys(literalObject(options)).map((value) => ({ ...state, [prop]: value })));
  }
  for (const [index, state] of states.entries()) {
    for (const framework of ["react", "javascript"]) {
      const code = name === "first-chart" && framework === "react" ? firstChart : exampleCode(name, framework, state);
      files.set(resolve(virtualRoot, `live-${name}-${index}-${framework}.tsx`), code);
      liveCount++;
    }
  }
}
const options = {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.ReactJSX,
  strict: true, skipLibCheck: true, noEmit: true, allowImportingTsExtensions: true,
  baseUrl: root, paths: {
    "@/components/ui/kvick-chart": ["registry/default/ui/kvick-chart.tsx"],
    "@/components/*": ["registry/default/blocks/*"],
    "@/lib/utils": ["apps/demo/src/lib/utils.ts"],
  },
};
const host = ts.createCompilerHost(options);
const originalRead = host.readFile.bind(host);
const originalExists = host.fileExists.bind(host);
const originalDirectory = host.directoryExists.bind(host);
host.readFile = (path) => files.get(resolve(path)) ?? originalRead(path);
host.fileExists = (path) => files.has(resolve(path)) || originalExists(path);
host.directoryExists = (path) => resolve(path) === virtualRoot || originalDirectory(path);
host.getSourceFile = (path, version) => {
  const text = host.readFile(path);
  return text === undefined ? undefined : ts.createSourceFile(path, text, version, true);
};
const program = ts.createProgram([...files.keys()], options, host);
const diagnostics = ts.getPreEmitDiagnostics(program);
if (diagnostics.length) {
  process.stderr.write(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => root,
    getCanonicalFileName: (file) => file,
    getNewLine: () => "\n",
  }));
  process.exitCode = 1;
} else {
  console.log(`Checked ${guides.length} guides, ${files.size - liveCount - readmeCount - 1} guide modules, ${readmeCount} package READMEs, homepage code, ${liveCount} live snippets, and internal guide links.`);
}
