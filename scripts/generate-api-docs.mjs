import fs from "node:fs";
import path from "node:path";
import * as ts from "typescript/ast";
import { API, JsxEmit, ModuleKind, ModuleResolutionKind, ScriptTarget, SignatureKind, SymbolFlags, TypeFormatFlags } from "typescript/sync";

/**
 * Writes the API reference as Markdown from the package sources.
 *
 * Prose comes only from the doc comment on an export. `--check` writes nothing and fails
 * if a public export has no comment.
 */

const root = path.resolve(import.meta.dirname, "..");
const outputDir = path.join(root, "apps/site/.generated/api");
const checkOnly = process.argv.includes("--check");

const packages = [
  {
    name: "@kvickchart/core",
    slug: "core",
    entry: "packages/core/src/index.ts",
    summary:
      "Definitions, data, state, commands, and events, without React.",
  },
  {
    name: "@kvickchart/react",
    slug: "react",
    entry: "packages/react/src/index.ts",
    summary:
      "Hooks and Chart parts for React. It also exports the common parts of the core package.",
  },
  {
    name: "@kvickchart/wasm-renderer",
    slug: "wasm-renderer",
    entry: "packages/wasm-renderer/src/index.ts",
    summary: "The worker and WebAssembly renderer, for integrations without the React package.",
  },
];

const sourceFiles = packages.flatMap(({ entry }) => {
  const srcDir = path.join(root, path.dirname(entry));
  return fs
    .readdirSync(srcDir, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile() && /\.tsx?$/.test(item.name))
    .map((item) => path.join(item.parentPath, item.name));
});

const api = new API();
const [program] = api.createSnapshot({
  createPrograms: [{
    rootFiles: sourceFiles,
    compilerOptions: {
      allowImportingTsExtensions: true,
      jsx: JsxEmit.ReactJSX,
      module: ModuleKind.NodeNext,
      moduleResolution: ModuleResolutionKind.NodeNext,
      noEmit: true,
      paths: Object.fromEntries(packages.map(({ name, entry }) => [name, [path.join(root, entry)]])),
      skipLibCheck: true,
      target: ScriptTarget.ESNext,
    },
  }],
}).operation.createdPrograms;
const { checker } = program.getProject();

const declarationOf = (symbol) => (symbol.valueDeclaration ?? symbol.declarations[0])?.resolve();

/** Keeps type names such as Map<string> in prose from being read as HTML. */
function escapeProse(value) {
  return value.replace(/`[^`]*`|</g, (match) => (match === "<" ? "&lt;" : match));
}

/** Long unions and object types are unreadable inline; wrap them onto lines. */
function formatSignature(text) {
  if (text.length <= 88) return text;
  return text.replace(/ \| /g, "\n  | ").replace(/; /g, ";\n  ");
}

/** A type's own source, so its fields and their comments are on the page and not just its name. */
function typeSource(symbol) {
  const declaration = symbol.declarations.map((item) => item.resolve()).find(
    (item) => ts.isTypeAliasDeclaration(item) || ts.isInterfaceDeclaration(item),
  );
  return declaration?.getText().replace(/^export /, "");
}

function signatureOf(symbol) {
  const declaration = declarationOf(symbol);
  if (!declaration) return symbol.name;
  const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
  const call = [SignatureKind.Call, SignatureKind.Construct].flatMap((kind) => checker.getSignaturesOfType(type, kind))[0];
  if (call) {
    return checker.signatureToString(
      call,
      declaration,
      TypeFormatFlags.NoTruncation | TypeFormatFlags.WriteArrowStyleSignature,
    );
  }
  return checker.typeToString(
    checker.getDeclaredTypeOfSymbol(symbol),
    declaration,
    TypeFormatFlags.NoTruncation,
  );
}

/** Split the surface so callable API is not buried in an alphabetical type dump. */
function kindOf(symbol) {
  if (symbol.flags & (SymbolFlags.Function | SymbolFlags.Method)) return "function";
  if (symbol.flags & (SymbolFlags.TypeAlias | SymbolFlags.Interface)) return "type";
  const declaration = declarationOf(symbol);
  if (declaration) {
    const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
    if (checker.getSignaturesOfType(type, SignatureKind.Call).length) return "function";
  }
  if (symbol.flags & SymbolFlags.Variable) return "value";
  return "type";
}

function exportedSymbols(entry) {
  const file = program.getSourceFile(path.join(root, entry));
  if (!file) throw new Error(`Missing API entry point: ${entry}`);
  const module = checker.getSymbolAtLocation(file);
  if (!module) throw new Error(`Cannot inspect API entry point: ${entry}`);
  return checker
    .getExportsOfModule(module)
    .map((exported) => {
      const symbol =
        exported.flags & SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      const declaration = declarationOf(symbol);
      const sourceFile = declaration?.getSourceFile();
      const position = declaration && sourceFile
        ? sourceFile.getLineAndCharacterOfPosition(declaration.getStart())
        : undefined;
      return {
        name: exported.name,
        documentation: symbol.getDocumentationComment(checker).trim(),
        signature: typeSource(symbol) ?? formatSignature(signatureOf(symbol)),
        kind: kindOf(symbol),
        source: sourceFile && position
          ? `${path.relative(root, sourceFile.fileName)}:${position.line + 1}`
          : entry,
      };
    })
    .filter(({ name }) => name !== "default")
    .sort((left, right) => left.name.localeCompare(right.name));
}

function section({ name, documentation, signature }) {
  const prose = documentation ? `${escapeProse(documentation)}\n\n` : "";
  return `### ${name}\n\n${prose}\`\`\`ts\n${signature}\n\`\`\``;
}

function packagePage(pkg, symbols, { before = "", after = "" } = {}) {
  const body = [
    ["Functions", symbols.filter((symbol) => symbol.kind === "function")],
    ["Values", symbols.filter((symbol) => symbol.kind === "value")],
    ["Types", symbols.filter((symbol) => symbol.kind === "type")],
  ]
    .filter(([, items]) => items.length > 0)
    .map(([title, items]) => `## ${title}\n\n${items.map(section).join("\n\n")}\n`)
    .join("\n");
  return `---\ntitle: ${pkg.name}\ndescription: ${pkg.summary}\n---\n\n${[before, body, after].filter(Boolean).join("\n")}`;
}

function findType(name) {
  for (const file of sourceFiles) {
    for (const statement of program.getSourceFile(file).statements) {
      if (ts.isTypeAliasDeclaration(statement) && statement.name.text === name) return statement;
    }
  }
  throw new Error(`Cannot find type ${name}`);
}

function discriminants(typeName, property) {
  const declaration = findType(typeName);
  if (!ts.isUnionTypeNode(declaration.type)) return [];
  const values = [];
  for (const member of declaration.type.types) {
    if (!ts.isTypeLiteralNode(member)) continue;
    const field = member.members.find(
      (candidate) =>
        ts.isPropertySignatureDeclaration(candidate) &&
        ts.isIdentifier(candidate.name) &&
        candidate.name.text === property,
    );
    if (
      field &&
      ts.isPropertySignatureDeclaration(field) &&
      field.type &&
      ts.isLiteralTypeNode(field.type) &&
      ts.isStringLiteral(field.type.literal)
    ) {
      const doc = ts
        .getJSDocCommentsAndTags(member)
        .map((node) => (typeof node.comment === "string" ? node.comment : ""))
        .join(" ")
        .trim();
      values.push({ value: field.type.literal.text, signature: member.getText(), doc });
    }
  }
  return values.sort((left, right) => left.value.localeCompare(right.value));
}

function unionSection(title, description, typeName, property) {
  const members = discriminants(typeName, property)
    .map(({ value, signature, doc }) =>
      `### ${value}\n\n${doc ? `${escapeProse(doc)}\n\n` : ""}\`\`\`ts\n${signature}\n\`\`\``)
    .join("\n\n");
  return `## ${title}\n\n${description}\n\n${members}\n`;
}

function chartPartsSection() {
  const file = program.getSourceFile(path.join(root, "packages/react/src/chart.tsx"));
  const statement = file?.statements.find(
    (node) =>
      ts.isVariableStatement(node) &&
      node.declarationList.declarations.some(
        (declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === "Chart",
      ),
  );
  const declaration = statement?.declarationList.declarations.find(
    (item) => ts.isIdentifier(item.name) && item.name.text === "Chart",
  );
  const object =
    declaration?.initializer &&
    ts.isCallExpression(declaration.initializer) &&
    declaration.initializer.arguments[0] &&
    ts.isObjectLiteralExpression(declaration.initializer.arguments[0])
      ? declaration.initializer.arguments[0]
      : undefined;

  const entries =
    object?.properties.filter(ts.isPropertyAssignment).map((property) => {
      const name = property.name.getText().replaceAll(/['"]/g, "");
      const target = ts.isIdentifier(property.initializer) ? property.initializer.text : undefined;
      const symbol = target ? checker.getSymbolAtLocation(property.name) : undefined;
      const doc = symbol
        ? symbol.getDocumentationComment(checker).trim()
        : "";
      return { name, target, doc };
    }) ?? [];

  if (!entries.length) throw new Error("Cannot find the parts of the Chart namespace.");
  const rows = entries.map(({ name, target, doc }) => {
    if (!doc) throw new Error(`Chart.${name} has no doc comment.`);
    return `| \`Chart.${name}\` | ${escapeProse(doc).replaceAll("\n", " ").replaceAll("|", "\\|")} | \`${target ?? name}Props\` |`;
  });
  return `## Chart parts\n\n| Part | Purpose | Props |\n| --- | --- | --- |\n${rows.join("\n")}\n\nParts that render an element also accept its HTML props.\n`;
}

const symbolsOf = new Map(packages.map((pkg) => [pkg.slug, exportedSymbols(pkg.entry)]));

if (checkOnly) {
  const undocumented = [];
  for (const [slug, symbols] of symbolsOf) {
    if (!symbols.length) throw new Error(`${slug} has no discoverable public exports.`);
    const missing = symbols.filter((symbol) => !symbol.documentation);
    console.log(`  ${slug.padEnd(14)} ${symbols.length - missing.length}/${symbols.length} documented`);
    undocumented.push(...missing.map((symbol) => `  - ${slug}: ${symbol.name} (${symbol.source})`));
  }
  if (undocumented.length) {
    throw new Error(`Public exports without a doc comment:\n${undocumented.join("\n")}`);
  }
}

const extras = {
  react: { before: chartPartsSection() },
  core: {
    after: [
      unionSection("Chart events", "What `onChartEvent` can receive.", "ChartEvent", "type"),
      unionSection("Validation errors", "What a failed command or an invalid chart can report.", "ChartValidationError", "code"),
      unionSection("Data transforms", "What `transforms` on a series accepts.", "DataTransformInput", "type"),
    ].join("\n"),
  },
};
const index = `---
title: API reference
description: Every public export with its type and description, generated from the source.
---

Most apps need only \`@kvickchart/react\`. It installs the other two packages.

| Package | Contents |
| --- | --- |
${["react", "core", "wasm-renderer"].map((slug) => {
  const pkg = packages.find((candidate) => candidate.slug === slug);
  return `| [${pkg.name}](${slug}.md) | ${pkg.summary} |`;
}).join("\n")}

See also the lists of [chart events](core.md#chart-events),
[validation errors](core.md#validation-errors), and [data transforms](core.md#data-transforms).
`;

if (!checkOnly) {
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "index.md"), index);
  for (const pkg of packages) {
    fs.writeFileSync(path.join(outputDir, `${pkg.slug}.md`), packagePage(pkg, symbolsOf.get(pkg.slug), extras[pkg.slug]));
  }
}
api.close();
