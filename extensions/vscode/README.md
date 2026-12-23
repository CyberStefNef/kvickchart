# KvickChart Viewer for VS Code

Embeds Python script charts using standard Run/Debug configurations. Install
`dist/extensions/kvickchart-viewer-VERSION.vsix` through **Extensions: Install from VSIX**,
then reload. Notebooks do not require this companion. This alpha is unpublished.

Build and test from the repository root:

```sh
npm run build:python
npm run test:python
npm run pack:python
KVICKCHART_TEST_VSIX=dist/extensions/kvickchart-viewer-VERSION.vsix node extensions/vscode/tests/check-ui.mjs
```

Editor tests use isolated profiles. `tests/check-notebook.mjs` tests standard
notebook output. See the [Python guide](../../docs/python.md) for usage and limits.
