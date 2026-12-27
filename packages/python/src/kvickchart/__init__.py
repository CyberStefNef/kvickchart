"""Interactive charts for Python scripts, VS Code and notebooks."""
import base64
import copy
from functools import wraps
import html
import json
import os
from pathlib import Path
import sys
from uuid import uuid4
from typing import Any, Literal, Generic, TypeVar
from . import _spec, _validate
from . import _definition as _definitions
from ._adapters import frame_columns, default_index
from ._spec import RangeField, range_field, color
from ._stream import encode_columns
from ._display import DisplayHandle, display_available
from ._compat import CONTRACT
from ._options import (
    ColorInput, StrokeOptions, FillOptions, MarkerOptions, SeriesOptions,
    LineOptions, ScatterOptions, BarOptions, AreaOptions, IntervalOptions,
    HeatmapOptions, PieOptions, RadarOptions, PolarBarOptions, PolarSectorOptions,
    RadialOptions, FinancialOptions,
    BoxPlotOptions, ErrorBarOptions, ScaleOptions, AxisFormatOptions, AxisOptions,
    ThemeOptions, LayoutOptions, InitialState, InteractionOptions, ChartOptions,
    ChartCreationOptions, Transform, WindowTransform, FilterTransform,
    CalculateTransform, BinTransform, AggregateTransform, HistogramTransform,
)
from ._fields import Column, Schema, Source, DynamicColumns, define_source, schema_code, column
from ._references import AxisId, XAxisId, YAxisId, PaneId, SeriesId
from ._definition import (define_chart, add_axis, add_pane, add_series, remove_axis,
    remove_pane, remove_series, set_pane_x_axes, set_pane_y_axes, set_series_pane,
    set_series_x, set_series_y, set_series_x_axis, set_series_y_axis,
    move_series_before, move_series_after, bind_definition)
from ._types import AxisDefinitionInput, PaneDefinitionInput, SeriesDefinitionInput, ChartDefinitionInput, SeriesType, Color

__version__ = CONTRACT["pythonVersion"]
__all__ = ["NativeFigure", "NativeRenderer", "BatchRenderError", "plot", "encode_columns", "Chart", "Renderer", "RangeField", "range_field", "color", "AxisDefinitionInput", "PaneDefinitionInput", "SeriesDefinitionInput", "ChartDefinitionInput", "SeriesType", "Color", "Column", "Schema", "Source", "define_source", "schema_code", "column", "DisplayHandle", "AxisId", "XAxisId", "YAxisId", "PaneId", "SeriesId", "define_chart", "add_axis", "add_pane", "add_series", "remove_axis", "remove_pane", "remove_series", "set_pane_x_axes", "set_pane_y_axes", "set_series_pane", "set_series_x", "set_series_y", "set_series_x_axis", "set_series_y_axis", "move_series_before", "move_series_after"]
Renderer = Literal["auto", "inline", "vscode", "jetbrains", "browser", "native", "file"]

def _builder(method):
    @wraps(method)
    def derived(self, *args, **kwargs):
        result = copy.copy(self)
        result._definition = _spec.json_copy(self._definition)
        result._layout = _spec.json_copy(self._layout)
        result._initial_state = _spec.json_copy(self._initial_state)
        result._interaction = _spec.json_copy(self._interaction)
        result._auto_axes = set(self._auto_axes)
        result._binding_types = dict(self._binding_types)
        result._field_refs = dict(self._field_refs)
        return method(result, *args, **kwargs)
    return derived



_SchemaT = TypeVar("_SchemaT", bound=Schema)


class Chart(Generic[_SchemaT]):
    def __init__(self, *, data: Any, definition: ChartDefinitionInput | None = None,
                 layout=None, column_names=None, schema=None, theme=None,
                 initial_state=None, interaction=None, title: str = "", height: int = 440) -> None:
        height = _spec.integer(height)
        if height is None or not 200 <= height <= 2000:
            raise ValueError("height must be an integer between 200 and 2000")
        self._source = data if isinstance(data, Source) else Source(data, schema, column_names=column_names)
        if schema is not None and isinstance(data, Source):
            raise TypeError("A typed Source already declares its schema")
        self._columns = self._source._store
        self._figure_id = str(uuid4())
        self._title = str(title)
        if len(self._title) > 1000:
            raise ValueError("Chart titles are limited to 1000 characters")
        self._height = height
        self._native_presentation = {}
        for section, value in (("layout", layout), ("interaction", interaction), ("theme", theme)):
            _validate.section_options(section, value)
        self._layout = _spec.options(layout or {})
        self._initial_state = _spec.json_copy(_validate.initial_state(initial_state))
        self._interaction = _spec.options(interaction or {})
        definition = define_chart() if definition is None else definition
        self._definition = _spec.json_copy(definition)
        if theme is not None:
            self._definition["theme"] = _spec.options(theme)
        self._field_refs = dict(getattr(definition, '_refs', {}))
        self._auto_axes = set(getattr(definition, '_auto_axes', ()))
        self._binding_types = bind_definition(definition, self._source)
        self._refresh_axes()

    @property
    def columns(self):
        return self._source.columns

    @property
    def definition(self):
        return _spec.json_copy(self._definition)

    @property
    def layout(self):
        return _spec.json_copy(self._layout)

    @property
    def initial_state(self):
        return _spec.json_copy(self._initial_state)

    @property
    def interaction(self):
        return _spec.json_copy(self._interaction)

    @property
    def title(self):
        return self._title

    @property
    def height(self):
        return self._height

    @_builder
    def with_definition(self, definition):
        self._binding_types = bind_definition(definition, self._source)
        self._definition = _spec.json_copy(definition)
        self._field_refs = dict(getattr(definition, '_refs', {}))
        self._auto_axes = set(getattr(definition, '_auto_axes', ()))
        self._refresh_axes()
        return self

    @_builder
    def with_options(self, *, title=None, height=None, theme=None, layout=None, initial_state=None, interaction=None):
        for section, value in (("layout", layout), ("interaction", interaction), ("theme", theme)):
            _validate.section_options(section, value)
        if title is not None:
            if len(str(title)) > 1000:
                raise ValueError("Chart titles are limited to 1000 characters")
            self._title = str(title)
        if height is not None:
            height = _spec.integer(height)
            if height is None or not 200 <= height <= 2000:
                raise ValueError("height must be between 200 and 2000")
            self._height = height
        if theme is not None:
            self._definition['theme'] = _spec.options(theme)
        for key, value in (('_layout', layout), ('_initial_state', initial_state), ('_interaction', interaction)):
            if value is not None:
                setattr(self, key, _spec.json_copy(_validate.initial_state(value)) if key == '_initial_state' else _spec.options(value))
        return self

    @property
    def data(self):
        """Column buffers; explicit replacement uses set_data()."""
        return {name: value.values if isinstance(value, _spec.Column) else value for name, value in self._columns.raw.items()}

    @_builder
    def set_data(self, data) -> "Chart":
        """Replace column bindings; show() explicitly hands off a new snapshot."""
        if isinstance(data, Source) and data._schema is not self._source._schema:
            raise TypeError("Replacement source must use the same schema")
        self._source = data if isinstance(data, Source) else self._source.with_data(data)
        self._columns = self._source._store
        for name, value_type in self._binding_types.items():
            self._source.check(name, value_type)
        # Existing bindings follow replacement data. Newly supplied references
        # must belong to that replacement source, while old versions retain theirs.
        self._field_refs = {key: Column(ref.name, ref._value_type, self._source._owner)
                            for key, ref in self._field_refs.items()}
        self._refresh_axes()
        return self

    def _refresh_axes(self):
        for axis in self._definition.get("axes", []):
            if axis["id"] not in self._auto_axes:
                continue
            fields = [series[axis["dimension"]] for series in self._definition.get("series", []) if series[axis["dimension"] + "Axis"] == axis["id"]]
            columns = [self._columns[field] for field in fields if field in self._columns]
            if not columns:
                continue
            if any(column.kind == "text" for column in columns):
                if any(column.kind != "text" for column in columns):
                    raise ValueError("Mixed numeric/category fields on an axis require an explicit category dictionary")
                categories = [value for column in columns for value in (column.categories or column.values) if value is not None]
                # Core needs a category; a blank one keeps a chart without any values valid.
                axis.update(type="category", categories=list(dict.fromkeys(categories)) or [" "])
            else:
                axis.pop("categories", None)
                axis["type"] = "time" if any(column.temporal for column in columns) else "number"

    def _edit(self, operation, *args, **options):
        definition = _definitions._Definition(self._definition, self._field_refs,
                                               self._source._owner, self._auto_axes)
        return self.with_definition(operation(definition, *args, **options))

    def add_series(self, series_id=None, *, type, x, y, x_axis=None, y_axis=None, pane=None, **options):
        """Add a series. Without a schema, columns can also be given by name."""
        _validate.series_options(type, options)
        x, y, options = self._bind_fields(x, y, options)
        return self._edit(add_series, series_id, type=type, x=x, y=y,
                          x_axis=x_axis, y_axis=y_axis, pane=pane, **options)

    def add_axis(self, axis_id, *, dimension=None, **options):
        return self._edit(add_axis, axis_id, dimension=dimension, **options)

    def add_pane(self, pane_id, *, x_axes, y_axes):
        return self._edit(add_pane, pane_id, x_axes=x_axes, y_axes=y_axes)

    def remove_axis(self, axis_id):
        return self._edit(remove_axis, axis_id)

    def remove_pane(self, pane_id):
        return self._edit(remove_pane, pane_id)

    def remove_series(self, series_id):
        return self._edit(remove_series, series_id)

    def set_pane_x_axes(self, pane_id, axis_ids):
        return self._edit(set_pane_x_axes, pane_id, axis_ids)

    def set_pane_y_axes(self, pane_id, axis_ids):
        return self._edit(set_pane_y_axes, pane_id, axis_ids)

    def set_series_pane(self, series_id, pane_id):
        return self._edit(set_series_pane, series_id, pane_id)

    def set_series_x(self, series_id, field):
        return self._edit(set_series_x, series_id, field)

    def set_series_y(self, series_id, field):
        return self._edit(set_series_y, series_id, field)

    def set_series_x_axis(self, series_id, axis_id):
        return self._edit(set_series_x_axis, series_id, axis_id)

    def set_series_y_axis(self, series_id, axis_id):
        return self._edit(set_series_y_axis, series_id, axis_id)

    def move_series_before(self, series_id, before_series_id):
        return self._edit(move_series_before, series_id, before_series_id)

    def move_series_after(self, series_id, after_series_id):
        return self._edit(move_series_after, series_id, after_series_id)

    def _bind_fields(self, x, y, options):
        """Resolve column names; typed references keep their declared type."""
        def field(value):
            return Column(self._source.resolve(value), object, self._source._owner) if isinstance(value, str) else value
        return field(x), field(y), {name: field(value) if name in _definitions.FIELD_CHANNELS else value
                                    for name, value in options.items()}

    def _add_series(self, kind: str, *, x, y, id: str | None = None,
                   pane: str = "main", x_axis: str = "x", y_axis: str = "y", **options) -> "Chart":
        """Adapt plot() shorthand to the same edits used by Chart builders."""
        _validate.series_options(kind, options)
        x, y, options = self._bind_fields(x, y, options)
        chart = self
        for axis in (XAxisId(x_axis), YAxisId(y_axis)):
            chart = chart.add_axis(axis)
            chart._auto_axes.add(str(axis))
        chart = chart.add_pane(PaneId(pane), x_axes=[XAxisId(x_axis)], y_axes=[YAxisId(y_axis)])
        options.setdefault('label', id if id is not None else y.name)
        return chart.add_series(SeriesId(id or f'{kind}-1'), type=kind, x=x, y=y,
                                x_axis=XAxisId(x_axis), y_axis=YAxisId(y_axis), pane=PaneId(pane), **options)

    @_builder
    def with_native_presentation(self, *, labels=(), lines=()):
        """Attach Rust-rendered labels/connectors. Coordinates reference an axis, paper or canvas."""
        self._native_presentation = _spec.options({'labels': labels, 'lines': lines})
        return self

    def _snapshot(self, *, interactive=False):
        metadata, blob = _spec.snapshot(self)
        if interactive:
            _spec.check_positions(self)
        if self._native_presentation:
            metadata['presentation'] = _spec.json_copy(self._native_presentation)
        return metadata, blob

    def freeze(self, *, width=1000, height=None, scale=1, css=""):
        """Validate and pack this chart once into a reusable native export job.

        The returned job owns detached metadata and packed source bytes. Reusing
        it in NativeRenderer avoids repeating Python source conversion.
        """
        from ._native import size
        from .native import NativeFigure
        width, height = size(self, width, height, scale)
        if not isinstance(css, str):
            raise TypeError("css must be a stylesheet string")
        metadata, data = self._snapshot()
        metadata["height"] = height
        return NativeFigure(metadata, data, width, height, float(scale), css,
                            {"native_series": len(metadata["definition"]["series"]),
                             "panes": len(metadata["definition"]["panes"]),
                             "packed_bytes": len(data)})

    def _payload(self):
        metadata, blob = self._snapshot(interactive=True)
        return {**metadata, "data": base64.b64encode(blob).decode()}

    def _repr_html_(self) -> str:
        bundle = Path(__file__).with_name("viewer.js")
        if not bundle.is_file():
            raise RuntimeError("Viewer assets are missing. Install a built KvickChart wheel or run pnpm build:python in a source checkout.")
        payload = json.dumps(self._payload(), allow_nan=False).replace("<", "\\u003c")
        identifier = "kvickchart-" + uuid4().hex
        # Standard text/html rich output, consumed by existing Jupyter renderers.
        # All runtime code and WASM are packaged locally, without CDN requests.
        script = bundle.read_text(encoding="utf-8").replace("</script", "<\\/script")
        return (f'<div id="{identifier}" style="min-height:{self.height + 32}px;width:100%;color-scheme:light dark" aria-label="{html.escape(self.title or "KvickChart", quote=True)}">Loading KvickChart…</div>'
                f'<script>{script}\nKvickChartViewer.mount(document.getElementById("{identifier}"),{payload});</script>')

    def _html_page(self) -> str:
        return ("<!doctype html><html lang='en'><head><meta charset='utf-8'>"
                "<meta name='viewport' content='width=device-width'>"
                f"<title>{html.escape(self.title or 'KvickChart')}</title>"
                "<style>body{margin:0;padding:12px;background:Canvas;color:CanvasText;color-scheme:light dark;font:13px sans-serif}</style>"
                f"</head><body>{self._repr_html_()}</body></html>")

    def show(self, *, renderer: Renderer = "auto", wait: bool = False, css: str | None = None) -> DisplayHandle | None:
        """Display in an IDE figure view, a notebook, or a standalone viewer.

        An installed adapter owns IDE figures for ordinary Run/Debug sessions.
        Notebooks use HTML output. Everything else, including an editor without
        its companion, opens a native window when this platform and session can
        show one, and the browser viewer otherwise. When a coding agent runs the
        script, the chart is saved as an image and its path is printed.
        """
        from importlib.util import find_spec
        from . import _file_display
        if renderer == "auto":
            renderer = os.environ.get("KVICKCHART_DISPLAY", "auto")
        if css is not None:
            if renderer not in ("auto", "native", "file"):
                raise ValueError("css requires renderer='native' or 'file'")
            if renderer == "auto":
                renderer = "file" if _file_display.in_agent() else "native"
        if renderer == "file":
            return _file_display.show(self, css=css)
        if renderer == "native":
            from ._native import show
            return show(self, wait=wait, **({'css': css} if css is not None else {}))
        if renderer not in ("auto", "inline", "vscode", "jetbrains", "browser"):
            raise ValueError("renderer must be auto, inline, vscode, jetbrains, browser, native, or file")
        if renderer == "browser":
            from ._browser import show
            return show(self, wait=wait)
        if renderer == "vscode":
            from ._adapter import show
            return show(self, wait=wait)
        ipython = sys.modules.get("IPython")
        shell = ipython.get_ipython() if ipython is not None else None
        from ._frontend import supports_inline_html
        interactive = supports_inline_html(shell) if renderer == "auto" else False
        if renderer == "inline" or (renderer == "auto" and interactive):
            from IPython.display import HTML, display
            display(HTML(self._repr_html_()))
            return None
        if (renderer == "auto" and _file_display.in_agent()
                and find_spec("kvickchart._kvickchart_native") is not None):
            return _file_display.show(self)
        if renderer == "auto":
            from ._adapter import discover, show as show_in_editor, in_vscode, suggest_setup
            # A matching VS Code workspace must not capture charts launched
            # by another editor or an ordinary shell in the same folder.
            if in_vscode():
                connection = discover()
                if connection is None:
                    suggest_setup(fallback=True)
                else:
                    # None means the companion speaks another protocol version.
                    view = show_in_editor(self, connection, wait=wait, fallback=True)
                    if view is not None:
                        return view
        if renderer in ("auto", "jetbrains"):
            from . import _jetbrains
            if renderer == "jetbrains" or _jetbrains.in_jetbrains():
                connection = _jetbrains.discover()
                if connection is not None:
                    return _jetbrains.show(self, connection, wait=wait)
                _jetbrains.suggest_setup(fallback=renderer == "auto")
                if renderer == "jetbrains":
                    return None
        if renderer == "auto":
            if display_available() and find_spec("kvickchart._kvickchart_native") is not None:
                from ._native import show
                return show(self, wait=wait)
        from ._browser import show
        return show(self, wait=wait)

    def to_bytes(self, *, format: Literal["png", "svg"] = "png", width: int = 1000,
                 height: int | None = None, scale: float = 1, css: str | None = None) -> bytes:
        """Render directly in Rust, including axes and text; no browser or subprocess."""
        from ._native import render
        return render(self, format=format, width=width, height=height, scale=scale, css=css)

    def save(self, path: str | Path, *, width: int = 1000, height: int | None = None,
             scale: float = 1, backend: Literal["native", "browser"] = "native", css: str | None = None) -> Path:
        """Save PNG or SVG with the native Rust exporter, or an interactive HTML page.

        A .html file is self-contained, works offline and fills its container,
        so it takes no width, scale or css.
        Install the matching kvickchart platform wheel. The browser exporter is an
        explicit compatibility option; native failures never launch a browser.
        """
        path = Path(path)
        if backend == "native":
            format = path.suffix.lower().removeprefix(".")
            if format in ("html", "htm"):
                if width != 1000 or scale != 1 or css is not None:
                    raise ValueError("HTML pages fill their container; width, scale and css apply to PNG and SVG")
                chart = self if height is None else self.with_options(height=height)
                path.write_text(chart._html_page(), encoding="utf-8")
                return path
            if format not in ("png", "svg"):
                raise ValueError(f"Cannot save {path.name!r}: use a .png, .svg or .html file name")
            path.write_bytes(self.to_bytes(format=format, width=width, height=height, scale=scale, css=css))
            return path
        if backend != "browser":
            raise ValueError("backend must be native or browser")
        if css is not None:
            raise ValueError("css requires the native PNG backend")
        if path.suffix.lower() != ".png" or height is not None or scale != 1:
            raise ValueError("The browser compatibility exporter supports PNG at chart height and scale=1")
        width = _spec.integer(width)
        if width is None or not 200 <= width <= 8192:
            raise ValueError("width must be an integer between 200 and 8192")
        from concurrent.futures import ThreadPoolExecutor
        with ThreadPoolExecutor(max_workers=1) as executor:
            return executor.submit(self._save_browser_png, path, width).result()

    def _save_browser_png(self, path, width):
        try:
            from playwright.sync_api import sync_playwright
        except ImportError as error:
            raise RuntimeError("PNG export needs kvickchart[browser-export] and playwright install chromium") from error
        with sync_playwright() as runtime:
            browser = runtime.chromium.launch(channel="chromium", args=["--enable-gpu"])
            try:
                page = browser.new_page(viewport={"width":width,"height":self.height}, device_scale_factor=1)
                output = "<style>body{margin:0}</style>" + self._repr_html_()
                # An HTTP origin lets module workers start normally. Requests are
                # fulfilled in-process; there is no server or network download.
                page.route("http://kvickchart.invalid/", lambda route: route.fulfill(content_type="text/html", body=output))
                page.goto("http://kvickchart.invalid/")
                page.locator('[data-status="rendered"]').wait_for(timeout=30000)
                page.locator('[data-status="rendered"]').screenshot(path=str(path))
            finally:
                browser.close()
        return Path(path)


def _column_error(channel, value, columns):
    names = [str(name) for name in columns]
    listed = ", ".join(names[:20]) + (", ..." if len(names) > 20 else "")
    problem = f"no column named {value!r}" if isinstance(value, str) else f"pass {channel}='column name'"
    return f"For a dataframe/table, {channel} must name an existing column: {problem}; available: {listed}"


def _column_name(value):
    """Whole-number dataframe columns are addressed by their text."""
    number = _spec.integer(value)
    return value if number is None else str(number)


def plot(data: Any = None, y: Any = None, *, x: Any = None, kind: str = "line", title: str = "", height: int = 440, **options) -> Chart:
    """plot(y), plot(x, y), plot(frame, x='time', y='value') or y=['a', 'b']."""
    typed_source = data if isinstance(data, Source) else None
    mapped = typed_source._store.raw if typed_source is not None else frame_columns(data) if data is not None else None
    if typed_source is not None:
        if y is None or x is None:
            raise TypeError("Plotting a Source requires explicit x and y column references")
        return Chart(data=typed_source, definition=define_chart(), title=title, height=height)._add_series(kind, x=x, y=y, **options)
    if mapped is not None:
        x, ys = _column_name(x), [_column_name(name) for name in (y if isinstance(y, (list, tuple)) and y else [y])]
        for name in ys:
            if not isinstance(name, str) or name not in mapped:
                raise ValueError(_column_error("y", name, mapped))
        if len(ys) > 1 and (given := {"id", "label"} & options.keys()):
            raise TypeError(f"{' and '.join(sorted(given))} can name only one series; each column in y labels its own")
        if x is None:
            source = dict(mapped)
            name = "__sample_index__"
            if name in source:
                raise ValueError("Supply x explicitly when __sample_index__ is already a column")
            column = _spec.Column(mapped[ys[0]])
            source[ys[0]] = column
            index = default_index(data)
            source[name] = index if index is not None else range_field(length=column.length)
            x = name
        else:
            source = mapped
        if not isinstance(x, str) or x not in source:
            raise ValueError(_column_error("x", x, mapped))
        result = Chart(data=source, definition=define_chart(), title=title, height=height)
        result = result._add_series(kind, x=x, y=ys[0], **options)
        for name in ys[1:]:
            result = result.add_series(type=kind, x=x, y=name, **{"label": name, **options})
    else:
        if x is not None and data is not None:
            raise TypeError("Use plot(x_values, y_values) or plot(y=y_values, x=x_values)")
        generated = x is None and (y is None or data is None)
        if y is None:
            y = data
        elif x is None:
            x = data
        if y is None:
            raise TypeError("Supply y values or x and y values")
        column = _spec.Column(y)
        index = default_index(y) if generated else None
        if index is not None:
            x, generated = index, False
        else:
            x = range_field(length=column.length) if generated else x
        result = Chart(data={"x": x, "y": column}, definition=define_chart(), title=title, height=height)
        result = result._add_series(kind, x="x", y="y", **options)
    return result



from .native import NativeFigure, NativeRenderer, BatchRenderError
__all__ += ["NativeFigure", "NativeRenderer", "BatchRenderError"]
