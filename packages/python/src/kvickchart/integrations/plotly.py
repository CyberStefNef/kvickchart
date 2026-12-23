"""Convert report-oriented Plotly figures to native Rust snapshots.

Supports line/scatter, floating vertical bars, stacked horizontal timelines and
labeled heatmaps. Unsupported visual features raise UnsupportedFigure; rendering
never falls back to Plotly, JavaScript or a browser. Plotly itself is not imported.
"""

import base64
import math
import re
from datetime import date, datetime

from .._spec import color as linear_color


class UnsupportedFigure(ValueError):
    """A figure uses a visual feature outside this bridge's supported subset."""


DEFAULT_COLORS = [
    "#636efa",
    "#ef553b",
    "#00cc96",
    "#ab63fa",
    "#ffa15a",
    "#19d3f3",
    "#ff6692",
    "#b6e880",
    "#ff97ff",
    "#fecb52",
]
NAMED_COLORS = {
    "black": "#000000",
    "white": "#ffffff",
    "red": "#ff0000",
    "green": "#008000",
    "blue": "#0000ff",
    "yellow": "#ffff00",
    "gray": "#808080",
    "grey": "#808080",
    "orange": "#ffa500",
    "transparent": "#00000000",
}


def _color(value, opacity=1.0):
    if not isinstance(value, str):
        raise UnsupportedFigure("Color must be a CSS color string")
    value = NAMED_COLORS.get(value.lower(), value)
    if value.startswith(("rgb(", "rgba(")):
        channels = [
            float(v.strip()) for v in value[value.index("(") + 1 : -1].split(",")
        ]
        if len(channels) not in (3, 4) or any(not 0 <= v <= 255 for v in channels[:3]):
            raise UnsupportedFigure("Invalid CSS RGB color")
        rgb = [v / 255 for v in channels[:3]]
        result = [
            v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in rgb
        ]
        result.append(channels[3] if len(channels) == 4 else 1.0)
    else:
        try:
            result = list(linear_color(value))
        except (ValueError, TypeError) as error:
            raise UnsupportedFigure(f"Unsupported CSS color: {value}") from error
    result[3] *= float(opacity)
    if any(not math.isfinite(v) or not 0 <= v <= 1 for v in result):
        raise UnsupportedFigure("Invalid RGBA color/opacity")
    return result


def _plain(value):
    if isinstance(value, dict):
        value = value.get("text", "")
    return re.sub(
        "<[^>]*>", "", str(value or "").replace("<br>", "\n").replace("<br />", "\n")
    )


from ..native import NativeFigure


def from_plotly(figure, *, width=None, height=None, scale=1.0, css=""):
    """Convert a Plotly figure/dict without importing or executing Plotly.

    Width/height are logical pixels; scale controls vector rasterization DPI.
    Axis arrays, category ordering, manual ranges and source marker order survive
    conversion. Hover-only information is not included in static images.
    """
    try:
        return _convert(figure, width=width, height=height, scale=scale, css=css)
    except UnsupportedFigure:
        raise
    except (TypeError, ValueError) as error:
        # Values Plotly tolerates or defines more broadly than this bridge.
        raise UnsupportedFigure(f"Unsupported figure value: {error}") from error


def _convert(figure, *, width, height, scale, css):
    try:
        import numpy as np
        import pandas as pd
    except ImportError as error:
        raise RuntimeError(
            "Install kvickchart[plotly] for the NumPy/Pandas figure bridge"
        ) from error
    fig = figure.to_plotly_json() if hasattr(figure, "to_plotly_json") else figure
    layout, traces = fig.get("layout", {}), fig.get("data", [])
    width = width if width is not None else layout.get("width", 1000)
    height = height if height is not None else layout.get("height", 440)
    from .._native import size

    size(None, width, height, scale)
    if layout.get("images"):
        raise UnsupportedFigure("Embedded images are not supported")
    palette = (
        layout.get("colorway")
        or layout.get("template", {}).get("layout", {}).get("colorway")
        or DEFAULT_COLORS
    )
    columns, blobs, column_cache, numeric_cache = [], [], {}, {}
    axis_types, categories, pairs, series, initial = {}, {}, [], [], {}
    labels, lines, hidden_legends = [], [], []
    counts = {
        "source_traces": len(traces),
        "source_finite_points": 0,
        "native_finite_points": 0,
        "timeline_intervals": 0,
        "cell_labels": 0,
    }
    color_cache = {}

    def color(value):
        if value not in color_cache:
            color_cache[value] = _color(value)
        return color_cache[value]

    def values(value):
        if isinstance(value, dict) and "bdata" in value:
            dtype = np.dtype(value["dtype"])
            if dtype.kind not in "iuf":
                raise UnsupportedFigure("Unsupported packed array dtype")
            out = np.frombuffer(
                base64.b64decode(value["bdata"], validate=True), dtype=dtype
            )
            if value.get("shape"):
                out = out.reshape(tuple(int(v) for v in value["shape"].split(",")))
            return out
        return [] if value is None else value

    def column(value):
        out = np.asarray(value, dtype="<f8")
        if out.ndim != 1 or np.isinf(out).any():
            raise UnsupportedFigure(
                "Columns must be one dimensional and contain no infinity"
            )
        blob = out.tobytes()
        if blob not in column_cache:
            name = f"c{len(columns)}"
            columns.append(
                {
                    "name": name,
                    "kind": "numeric",
                    "length": len(out),
                    "offset": sum(len(b) for b in blobs),
                    "byteLength": len(blob),
                }
            )
            blobs.append(blob)
            column_cache[blob] = name
        return column_cache[blob]

    def axis_layout(ref):
        return layout.get(ref[0] + "axis" + ref[1:], {})

    def numeric(value, ref):
        key = (id(value), ref)
        if key in numeric_cache:
            return numeric_cache[key]
        raw = values(value)
        sample = next((v for v in raw if v is not None), None)
        kind = "number"
        if (
            isinstance(sample, (datetime, date, np.datetime64))
            or isinstance(sample, str)
            and re.match(r"^\d{4}-\d{2}-\d{2}", sample)
        ):
            dates = pd.to_datetime(raw, utc=True, format="mixed", errors="raise")
            out = dates.as_unit("ms").asi8.astype(float)
            out[dates.isna()] = np.nan
            kind = "time"
        elif isinstance(sample, str):
            dictionary = categories.setdefault(
                ref, list(axis_layout(ref).get("categoryarray", []))
            )
            lookup = {v: i for i, v in enumerate(dictionary)}
            out = []
            for v in raw:
                if v is None:
                    out.append(np.nan)
                    continue
                if v not in lookup:
                    lookup[v] = len(dictionary)
                    dictionary.append(v)
                out.append(lookup[v])
            out = np.asarray(out, dtype=float)
            kind = "category"
        else:
            out = np.asarray(raw, dtype=float)
        if out.ndim != 1 or np.isinf(out).any():
            raise UnsupportedFigure("Unsupported axis data shape or infinite value")
        if ref in axis_types and axis_types[ref] != kind:
            raise UnsupportedFigure("Mixed axis data kinds")
        axis_types[ref] = kind
        numeric_cache[key] = out
        return out

    def binding(index, trace, x, y, mark):
        xr, yr = trace.get("xaxis", "x"), trace.get("yaxis", "y")
        pair = (xr, yr)
        if pair not in pairs:
            pairs.append(pair)
        if len(x) != len(y):
            raise UnsupportedFigure("Unaligned X/Y lengths")
        return {
            "id": f"trace-{index}",
            "label": _plain(trace.get("name", f"Trace {index + 1}")),
            "type": mark,
            "x": column(x),
            "y": column(y),
            "xAxis": xr,
            "yAxis": yr,
            "pane": f"pane-{pairs.index(pair)}",
        }

    def label(x, y, text, xr="x", yr="y", **style):
        labels.append(
            {
                "position": {"x": float(x), "y": float(y), "xRef": xr, "yRef": yr},
                "text": _plain(text),
                **style,
            }
        )

    def vector(value, length, default):
        raw = values(value) if value is not None else default
        if isinstance(raw, (list, tuple, np.ndarray)):
            if len(raw) != length:
                raise UnsupportedFigure(
                    "Per-point marker styles must match X/Y lengths"
                )
            return raw, True
        return [raw] * length, False

    # Bars share a category side by side unless the layout overlays them.
    grouped = {}
    if layout.get("barmode", "group") == "group":
        for i, trace in enumerate(traces):
            if trace.get("type") == "bar" and trace.get("visible") is not False:
                pair = (trace.get("xaxis", "x"), trace.get("yaxis", "y"))
                grouped.setdefault(pair, []).append(i)

    # Plotly horizontal stacks encode every gap/event as a separate trace. Accumulate
    # exact source lengths per category, then group nonoverlapping intervals by color.
    timeline = bool(traces) and all(
        t.get("type") == "bar" and t.get("orientation") == "h" for t in traces
    )
    if timeline:
        if layout.get("barmode") != "stack":
            raise UnsupportedFigure(
                "Horizontal bars require an explicit stacked timeline"
            )
        totals, groups, legend = {}, {}, {}
        for i, trace in enumerate(traces):
            if trace.get("visible") is False:
                continue
            xr, yr = trace.get("xaxis", "x"), trace.get("yaxis", "y")
            if (xr, yr) != ("x", "y") or trace.get("base") is not None:
                raise UnsupportedFigure(
                    "Timeline requires shared axes and implicit stacking"
                )
            lengths, ys = values(trace.get("x")), values(trace.get("y"))
            if len(lengths) != len(ys):
                raise UnsupportedFigure("Unaligned timeline lengths/categories")
            paint = trace.get("marker", {}).get("color", palette[i % len(palette)])
            if not isinstance(paint, str):
                raise UnsupportedFigure("Timeline color must be scalar")
            if trace.get("showlegend", True) and trace.get("name"):
                legend[paint] = _plain(trace["name"])
            if (
                trace.get("opacity", 1) != 1
                or trace.get("marker", {}).get("line", {}).get("width", 0) != 0
            ):
                raise UnsupportedFigure(
                    "Timeline opacity/outlines require explicit interval styles"
                )
            for length, y in zip(lengths, ys):
                if length is None or y is None:
                    continue
                length = float(length)
                if not math.isfinite(length) or length < 0:
                    raise UnsupportedFigure(
                        "Timeline lengths must be finite and nonnegative"
                    )
                start = totals.get(y, 0.0)
                totals[y] = start + length
                if length:
                    group = groups.setdefault(paint, ([], [], []))
                    group[0].append(start)
                    group[1].append(start + length)
                    group[2].append(y)
                    counts["timeline_intervals"] += 1
        for i, (paint, (starts, ends, ys)) in enumerate(groups.items()):
            x, y = numeric(starts, "x"), numeric(ys, "y")
            s = binding(i, {}, x, y, "interval")
            s.update(
                x2=column(ends),
                color=color(paint),
                label=legend.get(paint, paint),
                cellHeight=0.8,
                minWidth=0,
            )
            if paint not in legend:
                hidden_legends.append(s["id"])
            series.append(s)
        counts["source_finite_points"] = counts["native_finite_points"] = counts[
            "timeline_intervals"
        ]
    else:
        for i, trace in enumerate(traces):
            if trace.get("visible") is False:
                continue
            if trace.get("visible") == "legendonly":
                raise UnsupportedFigure(
                    "Legend-only trace visibility is not implemented"
                )
            kind = trace.get("type", "scatter")
            xr, yr = trace.get("xaxis", "x"), trace.get("yaxis", "y")
            if trace.get("error_x") or trace.get("error_y"):
                raise UnsupportedFigure("Error bars are not supported by this bridge")
            if kind == "heatmap":
                x, y = numeric(trace.get("x"), xr), numeric(trace.get("y"), yr)
                z = np.asarray(values(trace.get("z")), dtype=float)
                if z.shape != (len(y), len(x)) or np.isinf(z).any():
                    raise UnsupportedFigure("Heatmap matrix must match X/Y axes")
                if trace.get("showscale", True):
                    raise UnsupportedFigure("Heatmap colorbar is not implemented")
                stops = trace.get("colorscale")
                if not isinstance(stops, list) or len(stops) < 2:
                    raise UnsupportedFigure("Heatmaps require explicit color stops")
                lo, hi = (
                    float(trace.get("zmin", np.nanmin(z))),
                    float(trace.get("zmax", np.nanmax(z))),
                )
                if not math.isfinite(lo) or not math.isfinite(hi) or hi <= lo:
                    raise UnsupportedFigure("Invalid heatmap color domain")
                stop_x = np.asarray([s[0] for s in stops], dtype=float)
                if stop_x[0] != 0 or stop_x[-1] != 1 or np.any(np.diff(stop_x) < 0):
                    raise UnsupportedFigure("Heatmap stops must be ordered from 0 to 1")

                # Plotly interpolates in sRGB; convert the resulting exact cell color
                # to linear RGBA once. Values remain separate authoritative columns.
                def srgb(c):
                    return [
                        12.92 * v if v <= 0.0031308 else 1.055 * v ** (1 / 2.4) - 0.055
                        for v in c[:3]
                    ] + [c[3]]

                stop_rgb = np.asarray([srgb(color(s[1])) for s in stops])
                colors, codes, lookup = [], [], {}
                for value in z.flat:
                    if not np.isfinite(value):
                        codes.append(0)
                        continue
                    if float(value) not in lookup:
                        t = np.clip((value - lo) / (hi - lo), 0, 1)
                        rgba = [
                            float(np.interp(t, stop_x, stop_rgb[:, c]))
                            for c in range(4)
                        ]
                        paint = [
                            v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4
                            for v in rgba[:3]
                        ] + [rgba[3]]
                        lookup[float(value)] = len(colors)
                        colors.append(paint)
                    codes.append(lookup[float(value)])
                xx, yy = np.tile(x, len(y)), np.repeat(y, len(x))
                s = binding(i, trace, xx, yy, "heatmap")
                s.update(
                    value=column(z.ravel()),
                    colorField=column(codes),
                    colors=colors,
                    cellWidth=1,
                    cellHeight=1,
                    opacity=float(trace.get("opacity", 1)),
                )
                series.append(s)
                text = trace.get("text")
                if trace.get("texttemplate") not in (None, "%{text}"):
                    raise UnsupportedFigure(
                        "Heatmap texttemplate requires literal %{text}"
                    )
                if text is not None and trace.get("texttemplate"):
                    if np.shape(text) != z.shape:
                        raise UnsupportedFigure("Heatmap text matrix must match values")
                    font = trace.get("textfont", {})
                    for row in range(len(y)):
                        for col in range(len(x)):
                            if np.isfinite(z[row, col]):
                                label(
                                    x[col],
                                    y[row],
                                    text[row][col],
                                    xr,
                                    yr,
                                    size=float(font.get("size", 12)),
                                    color=color(font.get("color", "black")),
                                    dy=float(font.get("size", 12)) * 0.35,
                                    kind="cell",
                                    clip=True,
                                )
                                counts["cell_labels"] += 1
                counts["source_finite_points"] += int(np.isfinite(z).sum())
                counts["native_finite_points"] += int(np.isfinite(z).sum())
                hidden_legends.append(s["id"])
                continue
            x, y = numeric(trace.get("x"), xr), numeric(trace.get("y"), yr)
            points = int(np.count_nonzero(np.isfinite(x) & np.isfinite(y)))
            counts["source_finite_points"] += points
            counts["native_finite_points"] += points
            marker, line = trace.get("marker", {}), trace.get("line", {})
            if kind == "bar":
                if trace.get("orientation", "v") != "v" or layout.get("barmode") in (
                    "stack",
                    "relative",
                ):
                    raise UnsupportedFigure(
                        "Only floating vertical bars and timeline stacks are supported"
                    )
                base, _ = vector(trace.get("base"), len(x), 0)
                paints, _ = vector(
                    marker.get("color"), len(x), palette[i % len(palette)]
                )
                colors, codes = [], []
                for paint in paints:
                    rgba = color(paint)
                    if rgba not in colors:
                        colors.append(rgba)
                    codes.append(colors.index(rgba))
                s = binding(i, trace, x, y, "bar")
                s.update(
                    baselineField=column(base),
                    colorField=column(codes),
                    colors=colors,
                    opacity=float(trace.get("opacity", 1)),
                )
                group = grouped.get((xr, yr), [i])
                if len(group) == 1:
                    s["bandWidth"] = float(
                        0.8 if trace.get("width") is None else trace["width"]
                    )
                    offset = 0
                else:
                    slots = [traces[k].get("offsetgroup") for k in group]
                    named = [slot for slot in slots if slot is not None]
                    if len(set(named)) != len(named) or any(
                        traces[k].get(key) is not None
                        for k in group
                        for key in ("width", "offset")
                    ):
                        raise UnsupportedFigure(
                            "Grouped bars with their own width, offset or shared offsetgroup are not supported"
                        )
                    # The renderer divides each category's band over the group.
                    s["barGap"] = 0
                    offset = (group.index(i) - (len(group) - 1) / 2) * 0.8 / len(group)
                s["stroke"] = {
                    "color": color(marker.get("line", {}).get("color", "#00000000")),
                    "width": float(marker.get("line", {}).get("width", 0)),
                }
                series.append(s)
                if trace.get("text") is not None:
                    if trace.get("textposition") != "outside":
                        raise UnsupportedFigure(
                            "Bar labels currently require textposition=outside"
                        )
                    text = values(trace["text"])
                    if len(text) != len(x):
                        raise UnsupportedFigure("Bar text must match bar count")
                    font = trace.get("textfont", {})
                    for xx, yy, bb, value in zip(x, y, base, text):
                        label(
                            xx + offset,
                            max(float(bb), float(bb) + yy),
                            value,
                            xr,
                            yr,
                            dy=-7,
                            size=float(font.get("size", 12)),
                            color=color(font.get("color", "black")),
                        )
                hidden_legends.append(s["id"])
                continue
            if kind not in ("scatter", "scattergl"):
                raise UnsupportedFigure(f"Unsupported trace type: {kind}")
            mode = trace.get("mode", "lines")
            if mode not in ("lines", "markers") or trace.get("fill", "none") not in (
                None,
                "none",
            ):
                raise UnsupportedFigure(
                    "Only unfilled line/scatter traces are supported"
                )
            mask = np.isfinite(x) & np.isfinite(y)
            if trace.get("connectgaps"):
                x, y = x[mask], y[mask]
            s = binding(i, trace, x, y, "line" if mode == "lines" else "scatter")
            if mode == "lines":
                paint = line.get("color", palette[i % len(palette)])
                shape = line.get("shape", "linear")
                if shape not in ("linear", "hv", "vh"):
                    raise UnsupportedFigure("Unsupported line interpolation")
                s.update(
                    color=color(paint),
                    opacity=float(trace.get("opacity", 1)),
                    curve={"linear": "linear", "hv": "step-after", "vh": "step-before"}[
                        shape
                    ],
                    stroke={
                        "width": float(line.get("width", 2)),
                        "dash": line.get("dash", "solid"),
                    },
                )
            else:
                symbol = marker.get("symbol", "circle")
                if symbol not in ("circle", "square", "diamond"):
                    raise UnsupportedFigure("Unsupported marker symbol")
                # Styles are indexed against original rows even when observations are NaN.
                paints, pc = vector(
                    marker.get("color"), len(mask), palette[i % len(palette)]
                )
                sizes, ps = vector(marker.get("size"), len(mask), 6)
                opacity, po = vector(marker.get("opacity"), len(mask), 1)
                s["color"] = [
                    *color(paints[0] if len(paints) else palette[i % len(palette)])[:3],
                    1.0,
                ]
                s["marker"] = {"shape": symbol, "radius": 3, "stroke": {"width": 0}}
                if marker.get("line", {}).get("width", 0):
                    s["marker"]["stroke"] = {
                        "width": float(marker["line"]["width"]),
                        "color": color(marker["line"].get("color", "#000000")),
                    }
                styles = [
                    {
                        "color": color(c),
                        "radius": float(r) / 2,
                        "opacity": float(a) * float(trace.get("opacity", 1)),
                    }
                    for c, r, a in zip(paints, sizes, opacity)
                ]
                if trace.get("connectgaps"):
                    styles = [v for v, keep in zip(styles, mask) if keep]
                s["pointStyles"] = styles
            series.append(s)
            if trace.get("showlegend") is False:
                hidden_legends.append(s["id"])

    order = sorted(
        pairs,
        key=lambda pair: axis_layout(pair[1]).get("domain", [0, 1])[1],
        reverse=True,
    )
    panes = [
        {"id": f"pane-{pairs.index(p)}", "xAxes": [p[0]], "yAxes": [p[1]]}
        for p in order
    ]
    axes = []
    for ref, kind in axis_types.items():
        raw = axis_layout(ref)
        if raw.get("type") == "log" or raw.get("overlaying"):
            raise UnsupportedFigure(
                "Logarithmic/overlaid axes are not supported by this bridge"
            )
        axis = {
            "id": ref,
            "dimension": ref[0],
            "type": kind,
            "label": _plain(raw.get("title")),
            "format": {
                "locale": "de-DE" if layout.get("separators") == ",." else "en-US"
            },
            "zeroLine": False,
            "showTickLabels": raw.get("showticklabels", True),
        }
        if kind == "category":
            axis.update(
                categories=categories[ref],
                tickValues=list(range(len(categories[ref]))),
                tickLabels=categories[ref],
            )
        if raw.get("tickvals") is not None:
            axis["tickValues"] = (
                np.asarray(values(raw["tickvals"]), dtype=float)
                if kind == "category"
                and all(isinstance(v, (int, float)) for v in values(raw["tickvals"]))
                else numeric(raw["tickvals"], ref)
            ).tolist()
            axis["tickLabels"] = [
                _plain(v) for v in raw.get("ticktext", raw["tickvals"])
            ]
        axis["tickAngle"] = float(
            raw.get("tickangle", -45 if timeline and ref == "x" else 0)
        )
        axis["tickSize"] = float(
            raw.get("tickfont", {}).get("size", layout.get("font", {}).get("size", 12))
        )
        if raw.get("range") is not None:
            initial[ref] = {
                "source": "fixed",
                "domain": (
                    np.asarray(raw["range"], dtype=float)
                    if kind == "category"
                    else numeric(raw["range"], ref)
                ).tolist(),
            }
        elif raw.get("autorange") == "reversed":
            axis["scale"] = {"type": "linear", "reverse": True}
        axes.append(axis)
    if not panes or not series:
        raise UnsupportedFigure(
            "A native figure needs at least one visible data series"
        )
    if len(series) > 256:
        raise UnsupportedFigure("Converted figure exceeds 256 native series")
    for shape in layout.get("shapes", []):
        if (
            shape.get("type") != "line"
            or shape.get("line", {}).get("dash", "solid") != "solid"
        ):
            raise UnsupportedFigure("Only solid line layout shapes are supported")
        style = shape.get("line", {})
        lines.append(
            {
                "start": {
                    "x": shape["x0"],
                    "y": shape["y0"],
                    "xRef": shape.get("xref", "x"),
                    "yRef": shape.get("yref", "y"),
                },
                "end": {
                    "x": shape["x1"],
                    "y": shape["y1"],
                    "xRef": shape.get("xref", "x"),
                    "yRef": shape.get("yref", "y"),
                },
                "color": color(style.get("color", "#000000")),
                "width": float(style.get("width", 1)),
            }
        )
    for annotation in layout.get("annotations", []):
        if annotation.get("showarrow", True):
            raise UnsupportedFigure("Annotation arrows are not supported")
        font = annotation.get("font", {})
        label(
            annotation.get("x", 0.5),
            annotation.get("y", 0.5),
            annotation.get("text", ""),
            annotation.get("xref", "x"),
            annotation.get("yref", "y"),
            size=float(font.get("size", 12)),
            color=color(font.get("color", "black")),
            anchor={"left": "start", "center": "middle", "right": "end"}.get(
                annotation.get("xanchor", "center"), "middle"
            ),
            angle=float(annotation.get("textangle", 0)),
        )
    font = float(
        layout.get("xaxis", {})
        .get("tickfont", {})
        .get("size", layout.get("font", {}).get("size", 12))
    )
    source_margin = layout.get("margin", {})
    margins = {
        "left": max(65, 10 + font * 4.5, source_margin.get("l", 0)),
        "right": max(16, source_margin.get("r", 0)),
        "top": max(12, source_margin.get("t", 0)),
        "bottom": max(36, 10 + font * 3, source_margin.get("b", 0)),
    }
    if timeline:
        margins["bottom"] = max(margins["bottom"], 110)
    theme = {
        "background": color(layout.get("paper_bgcolor", "#ffffff")),
        "grid": {
            "vertical": layout.get("xaxis", {}).get("showgrid", not timeline),
            "horizontal": layout.get("yaxis", {}).get("showgrid", True),
        },
    }
    metadata = {
        "version": 2,
        "title": _plain(layout.get("title")),
        "layout": {
            "fontSize": max(8, min(64, font)),
            "legend": layout.get(
                "showlegend", not any(t.get("type") == "heatmap" for t in traces)
            ),
            "gap": 10,
            "margin": margins,
        },
        "definition": {"axes": axes, "panes": panes, "series": series, "theme": theme},
        "columns": columns,
        "initialState": {"axisDomains": initial},
        "presentation": {"labels": labels, "lines": lines},
    }
    # HTML/CSS styles remain editable by the caller; labels and marks are native Rust.
    presentation_css = (
        ":root{--space:0px;--legend-size:"
        + str(layout.get("legend", {}).get("font", {}).get("size", 12))
        + "px;--tick-size:"
        + str(font)
        + "px}.chart{gap:3px}"
    )
    for axis in axes:
        # Plotly presentation is translated at this optional compatibility boundary.
        ref = axis["id"]
        size = axis.pop("tickSize", font)
        angle = axis.pop("tickAngle", 0)
        presentation_css += f'.kvick-axis-tick-label[data-axis-id="{ref}"]{{font-size:{size}px;--kvick-tick-angle:{angle}deg}}'
    if layout.get("legend", {}).get("orientation", "v") != "h" and not timeline:
        presentation_css += '.chart{display:grid;grid-template-columns:minmax(0,1fr) max-content;grid-template-rows:auto 1fr;grid-template-areas:"header header" "plot legend"}.header{grid-area:header}.plot{grid-area:plot}.legend{grid-area:legend;flex-direction:column;gap:6px;align-items:flex-start}'
    hidden_set = set(hidden_legends)
    for s in series:
        if s["id"] in hidden_set:
            s["showLegend"] = False
    for sid in hidden_legends:
        presentation_css += '[data-series="' + sid + '"]{display:none}'
    counts.update(
        native_series=len(series),
        panes=len(panes),
        labels=len(labels),
        connectors=len(lines),
    )
    return NativeFigure(
        metadata,
        b"".join(blobs),
        width,
        height,
        float(scale),
        presentation_css + "\n" + css,
        counts,
    )
