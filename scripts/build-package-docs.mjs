import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, resolve } from "node:path";
import { agentGuide, plainMarkdown, readBlocks, readGuides, root, siteUrl } from "../apps/site/build/markdown.ts";

/**
 * Puts the guides into `@kvickchart/react`, so that a coding agent reads the ones that match
 * the installed version. `AGENTS.md` is the entry; the fields of each type are in `dist`.
 */

const target = resolve(root, "packages/react");
const docs = resolve(target, "docs");
rmSync(docs, { recursive: true, force: true });
mkdirSync(resolve(docs, "charts"), { recursive: true });

const link = (href) => {
  if (href.startsWith("/")) return `${siteUrl}${href}`;
  const [file, hash] = href.split("#");
  // The package has the source of each chart, and the website the page around it.
  if (!/^(api|charts)\//.test(file)) return href;
  return `${siteUrl}/docs/${file.replace(/\.md$/, "/index.md")}${hash ? `#${hash}` : ""}`;
};
// The source of every chart type comes along, so that it can be read without a network.
const blocks = readBlocks().map((block) => {
  const file = `charts/${basename(block.source)}`;
  copyFileSync(resolve(root, block.source), resolve(docs, file));
  return { ...block, fields: block.fields.replace(/\]\([^)]+\)$/, `](${file})`) };
});
const guides = readGuides();
for (const guide of guides) writeFileSync(resolve(docs, guide.file), plainMarkdown(guide, blocks, link));

const { version } = JSON.parse(readFileSync(resolve(target, "package.json"), "utf8"));
writeFileSync(resolve(target, "AGENTS.md"), `${agentGuide((file) => `docs/${file}`)}
## Documentation for version ${version}

${guides.map((guide) => `- [${guide.title}](docs/${guide.file}): ${guide.description}`).join("\n")}
- \`docs/charts/*.tsx\`: the source of every chart type.
- \`dist/*.d.ts\` here and in \`@kvickchart/core\`: every option with its type and a comment.
`);
console.log(`Wrote AGENTS.md, ${guides.length} guides, and ${blocks.length} charts into packages/react.`);
