import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

/**
 * Generates the API reference from the package sources.
 *
 * Two rules keep the output honest:
 *
 * 1. Prose is only ever a doc comment written on the export itself. An
 *    undocumented symbol shows its signature and nothing else — filler
 *    sentences would read like documentation without being any.
 * 2. `--check` fails when the committed pages are stale and reports how much of
 *    each package is actually documented, so the gap is visible in CI instead
 *    of hidden behind generated text.
 */

const root = path.resolve(import.meta.dirname, "..");
const outputDir = path.join(root, "apps/site/content/docs/api");
const checkOnly = process.argv.includes("--check");
const banner = "{/* GENERATED FILE — run `npm run generate:site`; do not edit. */}";

const packages = [
  {
    name: "@kvickchart/core",
    slug: "core",
    entry: "packages/core/src/index.ts",
    summary:
      "The framework-independent engine: chart definitions, normalized data, feature state, commands, events, and the renderer contract.",
  },
  {
    name: "@kvickchart/react",
    slug: "react",
    entry: "packages/react/src/index.ts",
    summary:
      "React lifecycle integration, the headless `Chart.*` primitives, and the hooks that expose chart state to components.",
  },
  {
    name: "@kvickchart/wasm-renderer",
    slug: "wasm-renderer",
    entry: "packages/wasm-renderer/src/index.ts",
    summary: "The worker bridge and WASM runtime that back the default renderer.",
  },
];

const sourceFiles = packages.flatMap(({ entry }) => {
  const srcDir = path.join(root, path.dirname(entry));
  return fs
    .readdirSync(srcDir, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile() && /\.tsx?$/.test(item.name))
    .map((item) => path.join(item.parentPath, item.name));
});

const program = ts.createProgram(sourceFiles, {
  allowImportingTsExtensions: true,
  baseUrl: root,
  jsx: ts.JsxEmit.ReactJSX,
  module: ts.ModuleKind.NodeNext,
  moduleResolution: ts.ModuleResolutionKind.NodeNext,
  noEmit: true,
  paths: {
    "@kvickchart/core": ["packages/core/src/index.ts"],
    "@kvickchart/react": ["packages/react/src/index.ts"],
    "@kvickchart/wasm-renderer": ["packages/wasm-renderer/src/index.ts"],
  },
  skipLibCheck: true,
  target: ts.ScriptTarget.ESNext,
});
const checker = program.getTypeChecker();

function mdxEscape(value) {
  return value.replaceAll("{", "&#123;").replaceAll("}", "&#125;");
}

/** Frontmatter values may contain colons, so always emit a quoted scalar. */
function yamlString(value) {
  return `"${value.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** Long unions and object types are unreadable inline; wrap them onto lines. */
function formatSignature(text) {
  if (text.length <= 88) return text;
  return text.replace(/ \| /g, "\n  | ").replace(/; /g, ";\n  ");
}

function signatureOf(symbol) {
  const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
  if (!declaration) return symbol.getName();
  const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
  const call = type.getCallSignatures()[0] ?? type.getConstructSignatures()[0];
  if (call) {
    return checker.signatureToString(
      call,
      declaration,
      ts.TypeFormatFlags.NoTruncation | ts.TypeFormatFlags.WriteArrowStyleSignature,
    );
  }
  return checker.typeToString(
    checker.getDeclaredTypeOfSymbol(symbol),
    declaration,
    ts.TypeFormatFlags.NoTruncation,
  );
}

/** Split the surface so callable API is not buried in an alphabetical type dump. */
function kindOf(symbol) {
  if (symbol.flags & (ts.SymbolFlags.Function | ts.SymbolFlags.Method)) return "function";
  if (symbol.flags & (ts.SymbolFlags.TypeAlias | ts.SymbolFlags.Interface)) return "type";
  const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
  if (declaration) {
    const type = checker.getTypeOfSymbolAtLocation(symbol, declaration);
    if (type.getCallSignatures().length) return "function";
  }
  if (symbol.flags & ts.SymbolFlags.Variable) return "value";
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
        exported.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(exported) : exported;
      const declaration = symbol.valueDeclaration ?? symbol.declarations?.[0];
      const sourceFile = declaration?.getSourceFile();
      const position = declaration && sourceFile
        ? sourceFile.getLineAndCharacterOfPosition(declaration.getStart())
        : undefined;
      return {
        name: exported.getName(),
        documentation: ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim(),
        signature: signatureOf(symbol),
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
  const prose = documentation ? `${documentation}\n\n` : "";
  return `### ${name}\n\n${prose}\`\`\`ts\n${mdxEscape(formatSignature(signature))}\n\`\`\``;
}

function packagePage(pkg, symbols) {
  const groups = [
    ["Functions", symbols.filter((symbol) => symbol.kind === "function")],
    ["Values", symbols.filter((symbol) => symbol.kind === "value")],
    ["Types", symbols.filter((symbol) => symbol.kind === "type")],
  ].filter(([, items]) => items.length > 0);

  const documented = symbols.filter((symbol) => symbol.documentation).length;
  const body = groups
    .map(([title, items]) => `## ${title}\n\n${items.map(section).join("\n\n")}`)
    .join("\n\n");

  return `---
title: ${yamlString(pkg.name)}
description: ${yamlString(pkg.summary)}
---

${banner}

${pkg.summary}

Generated from \`${pkg.entry}\`. ${documented} of ${symbols.length} exports carry
source documentation; the rest show their resolved signature only.

${body}
`;
}

function findType(name) {
  for (const sourceFile of program.getSourceFiles()) {
    if (!sourceFile.fileName.startsWith(path.join(root, "packages/"))) continue;
    for (const statement of sourceFile.statements) {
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
        ts.isPropertySignature(candidate) &&
        ts.isIdentifier(candidate.name) &&
        candidate.name.text === property,
    );
    if (
      field &&
      ts.isPropertySignature(field) &&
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

function unionPage(title, description, typeName, property) {
  const members = discriminants(typeName, property);
  const rows = members
    .map(
      ({ value, signature, doc }) =>
        `## \`${value}\`\n\n${doc ? `${doc}\n\n` : ""}\`\`\`ts\n${mdxEscape(signature)}\n\`\`\``,
    )
    .join("\n\n");
  return `---
title: ${yamlString(title)}
description: ${yamlString(description)}
---

${banner}

${description} Generated from the \`${typeName}\` union — ${members.length} members.

${rows}
`;
}

function chartPrimitivesPage() {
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
      const symbol = target ? checker.getSymbolAtLocation(property.initializer) : undefined;
      const doc = symbol
        ? ts.displayPartsToString(symbol.getDocumentationComment(checker)).trim()
        : "";
      return { name, target, doc };
    }) ?? [];

  const rows = entries
    .map(
      ({ name, target, doc }) =>
        `| \`Chart.${name}\` | ${doc || "—"} | \`${target ?? name}Props\` |`,
    )
    .join("\n");

  return `---
title: "Chart primitives"
description: "The headless presentation primitives frozen on the React Chart namespace."
---

${banner}

Generated from the \`Chart\` namespace in \`packages/react/src/chart.tsx\` — ${entries.length} primitives.

| Primitive | Purpose | Props |
| --- | --- | --- |
${rows}

Every primitive accepts the intrinsic props of the element it renders, plus
\`asChild\` where it renders a single child. See
[@kvickchart/react](/docs/api/react) for the exact prop types.
`;
}

const generated = new Map();
const coverage = new Map();

for (const pkg of packages) {
  const symbols = exportedSymbols(pkg.entry);
  coverage.set(pkg.slug, symbols);
  generated.set(`${pkg.slug}.mdx`, packagePage(pkg, symbols));
}

generated.set(
  "events.mdx",
  unionPage(
    "Chart events",
    "Every event the chart core emits.",
    "ChartEvent",
    "type",
  ),
);
generated.set(
  "validation-errors.mdx",
  unionPage(
    "Validation errors",
    "Every stable validation error code and its payload.",
    "ChartValidationError",
    "code",
  ),
);
generated.set(
  "transforms.mdx",
  unionPage(
    "Data transforms",
    "Every transform discriminant and its input shape.",
    "DataTransformInput",
    "type",
  ),
);
generated.set("chart-primitives.mdx", chartPrimitivesPage());

generated.set(
  "index.mdx",
  `---
title: "API reference"
description: "Generated from the public package sources on every site build."
---

${banner}

Every page below is generated from the package sources, so a signature here is
the signature that ships. Prose comes from the doc comment on the export
itself — where a symbol has none, only its signature appears.

## Packages

- [@kvickchart/core](/docs/api/core) — definitions, data, state, commands, events
- [@kvickchart/react](/docs/api/react) — hooks and headless primitives
- [@kvickchart/wasm-renderer](/docs/api/wasm-renderer) — worker bridge and runtime

## Enumerations

- [Chart primitives](/docs/api/chart-primitives)
- [Chart events](/docs/api/events)
- [Validation errors](/docs/api/validation-errors)
- [Data transforms](/docs/api/transforms)
`,
);

generated.set(
  "meta.json",
  `${JSON.stringify(
    {
      title: "API reference",
      pages: [
        "index",
        "core",
        "react",
        "wasm-renderer",
        "chart-primitives",
        "events",
        "validation-errors",
        "transforms",
      ],
    },
    null,
    2,
  )}\n`,
);

if (checkOnly) {
  const stale = [...generated].filter(([file, contents]) => {
    const target = path.join(outputDir, file);
    return !fs.existsSync(target) || fs.readFileSync(target, "utf8") !== contents;
  });
  if (stale.length) {
    throw new Error(
      `Generated API reference is stale: ${stale.map(([file]) => file).join(", ")}. ` +
        "Run `npm run generate:site`.",
    );
  }

  let total = 0;
  let documented = 0;
  const undocumented = [];
  for (const [slug, symbols] of coverage) {
    if (!symbols.length) throw new Error(`${slug} has no discoverable public exports.`);
    const withDocs = symbols.filter((symbol) => symbol.documentation).length;
    total += symbols.length;
    documented += withDocs;
    const percent = Math.round((withDocs / symbols.length) * 100);
    console.log(`  ${slug.padEnd(14)} ${withDocs}/${symbols.length} documented (${percent}%)`);
    undocumented.push(
      ...symbols
        .filter((symbol) => !symbol.documentation)
        .map((symbol) => `${slug}: ${symbol.name} (${symbol.source})`),
    );
  }
  console.log(
    `  ${"total".padEnd(14)} ${documented}/${total} documented (${Math.round((documented / total) * 100)}%)`,
  );
  if (undocumented.length) {
    throw new Error(
      `Public exports without source documentation:\n${undocumented
        .map((symbol) => `  - ${symbol}`)
        .join("\n")}`,
    );
  }
} else {
  fs.mkdirSync(outputDir, { recursive: true });
  for (const [file, contents] of generated) {
    fs.writeFileSync(path.join(outputDir, file), contents);
  }
}
