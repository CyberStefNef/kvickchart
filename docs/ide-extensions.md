# Editor extensions and MCP server

The Python distribution contains the Python API, private Rust extension and the
viewer required for offline notebook/browser rendering. It does not contain a
VS Code VSIX, JetBrains JAR/ZIP, IDE SDK, editor runtime or plugin installer.
The source distribution is restricted to Python/Rust sources and their required
assets/licenses. IDE companions are optional consumers of the versioned display
protocol, not dependencies of native export.

| Component | Distribution | Artifact |
| --- | --- | --- |
| Python API and native export | PyPI: `kvickchart` | Platform wheel and source archive |
| VS Code companion | Visual Studio Marketplace | Separate VSIX |
| PyCharm companion | JetBrains Marketplace | Separate plugin ZIP |
| MCP server | Not published | `.mcpb` file |

IDE companions share KvickChart's version. An installed companion can still be older or
newer than the Python package, so compatibility is determined by the display protocol,
chart snapshot version and viewer API, not by comparing versions. Python packaging does
not build or package IDE plugins.
Shared renderer source may still be reused by build scripts in this monorepo.

## VS Code release

Run `npm run pack:vscode` to produce `dist/extensions/kvickchart-viewer-VERSION.vsix`.
The default manifest publisher is `kvickchart`; register/verify that publisher
before the first marketplace upload. Run protocol and editor smoke checks against
the exact VSIX. Publish the verified VSIX with the official `vsce` CLI using the
publisher credential. Python packages must not contain that credential.

## JetBrains release

Run `python extensions/jetbrains/build.py --ide /path/to/pycharm-262` to produce
`dist/extensions/kvickchart-jetbrains-VERSION.zip`. This adapter currently targets
platform build 262. Run JetBrains Plugin Verifier and the documented runner/JCEF
smoke checks against the exact artifact, then upload through the vendor's
JetBrains Marketplace account. Do not broaden the supported IDE range without
qualification.

## MCP server release

Run `npm run pack:mcp` to produce `dist/extensions/kvickchart-VERSION.mcpb`, which the
Claude desktop app installs. Run `npm run test:mcp`, then install the exact
file in the Claude desktop app on macOS and Windows and check that a chart is live.
The server is unpublished: no npm package or download exists yet.

## Current publication status

The IDE companions remain unpublished alpha artifacts until publisher/vendor
accounts and marketplace validation are completed. Local VSIX/ZIP installation
is a contributor/testing path, not an item shipped by `pip install kvickchart`.
Native export and notebooks/browser use do not require either IDE companion.
