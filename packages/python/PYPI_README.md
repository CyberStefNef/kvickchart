# KvickChart for Python

Interactive charts for scripts and notebooks, with shared Rust chart geometry.
The platform wheel bundles browser-free PNG/SVG export and a Rust OS window;
notebooks and embedded editor previews use the web renderer.

```python
import kvickchart as kc

chart = kc.plot([1, 4, 2])
view = chart.show()
```

Typed columns, assigned builders and dataframe inputs are supported. Optional
VS Code/PyCharm companions embed script previews; notebooks use standard HTML.
IDE companions are distributed separately through their marketplaces; they are
not included in the Python package and remain unpublished alpha integrations.

Install the Python package with `pip install --pre kvickchart`. The initial
binary release supports Linux x86-64, glibc 2.28+, and CPython 3.10 or newer.
macOS, Windows, ARM64 and free-threaded Python are not qualified release targets.

With the `kvickchart` platform wheel installed:

```python
chart.save("chart.png", width=1920, scale=2)
view = chart.show(renderer="native")
```

Native `save()` is the default; it never silently launches Chromium. The explicit
`backend="browser"` compatibility path needs Playwright. Native windows use the
same Rust presentation as export. See `packages/python-native/README.md` for
coverage, build commands and the Rust-only API.

See the [Python guide](https://github.com/CyberStefNef/kvickchart/blob/main/docs/python.md)
for installation, typed examples, export and development commands.
