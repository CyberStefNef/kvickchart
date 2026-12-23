# KvickChart Viewer for PyCharm

Embeds script charts in a KvickChart tool window using existing Run/Debug
configurations and JCEF. This unpublished alpha targets platform build 262.

```sh
python extensions/jetbrains/build.py --ide /path/to/pycharm
```

Install `dist/extensions/kvickchart-jetbrains-VERSION.zip` using **Settings > Plugins >
Install Plugin from Disk**, then restart. Update alongside the Python wheel.

For SDK changes, run and debug `examples/python/main.py` using the ordinary
Python runner, including a debug configuration whose working directory is
outside the project. Check that the embedded chart survives Python exit, zooms,
follows theme changes and copies a PNG. The build checks SDK API compatibility;
this smoke check covers the IDE-owned UI and runner integration.

See the [Python guide](../../docs/python.md) for usage and support limits.
