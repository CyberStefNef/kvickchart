# Editor extensions

They show the charts of Python scripts inside VS Code or PyCharm. Without them, `chart.show()`
opens a window or a browser tab. Notebooks need no extension.

They are not in a marketplace yet. Build them from this repository after the
[setup](../CONTRIBUTING.md#set-up):

| Editor | Build | Install |
| --- | --- | --- |
| VS Code | `pnpm pack:vscode` | **Extensions: Install from VSIX** |
| PyCharm 2026.2 (build 262) | `python extensions/jetbrains/build.py --ide /path/to/pycharm` | **Settings > Plugins > Install Plugin from Disk** |

The files are in `dist/extensions`. Restart the editor afterwards and run your script as usual.
Build the extension and the Python package from the same version: if they do not fit together,
`show()` says so and opens the chart outside the editor.

`show(renderer="vscode")` and `show(renderer="jetbrains")` fail instead of falling back.
Both are tested on Linux only. Remote interpreters are not supported.
