# KvickChart Viewer for VS Code

Shows the charts of Python scripts inside VS Code when you run or debug them. Notebooks do not need it.
[Install it](https://github.com/CyberStefNef/kvickchart/blob/main/docs/ide-extensions.md) from this
repository; it is not in the Marketplace yet.

To test the packed file:

```sh
pnpm pack:vscode
KVICKCHART_TEST_VSIX=dist/extensions/kvickchart-viewer-VERSION.vsix node extensions/vscode/tests/check-ui.mjs
```
