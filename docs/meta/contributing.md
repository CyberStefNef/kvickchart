# Contributing

Edit guides, examples, and generated API documentation.

Package version: 0.5.0
Page: https://cyberstefnef.github.io/kvickchart/docs/meta/contributing
Markdown: https://cyberstefnef.github.io/kvickchart/docs/meta/contributing.md



Guide pages live in `apps/site/content/docs`. Add a page to its folder's
`meta.json` so it appears in navigation. Keep procedures concrete, use exported
APIs, and state required setup before a snippet.

Fenced TypeScript examples are typechecked together per page. Examples that import
`./first-chart` use the complete quick-start file. The live-control snippets are
also checked for every control value. Run:

```bash
npm run build
npm run test:docs
npm run test:api-docs
npm run test:site
```

API pages are generated from package exports and JSDoc by `npm run generate:site`.
Edit the source documentation, not `content/docs/api`. The coverage check fails
when a public export lacks documentation.

Live previews belong in `apps/site/src/examples`; control snippets are generated
in `apps/site/src/live/code.ts`. Keep their selected API consistent, and do not
claim that illustrative snippets are the exact source of a separate preview.
