"""Real Rust output and the no-browser contract; requires the optional native wheel."""

import importlib.util
import os
from pathlib import Path
import struct
import tempfile
import unittest
from unittest.mock import patch
import kvickchart as kc


@unittest.skipUnless(
    importlib.util.find_spec("kvickchart._kvickchart_native"),
    "native wheel is not installed",
)
class NativeExportTests(unittest.TestCase):
    def setUp(self):
        self.chart = kc.plot(
            [1.0, 3.0, 2.0, 4.0], title="Rust <export> & labels", height=220
        )

    def test_default_save_uses_no_browser_or_subprocess_even_without_display(self):
        with (
            tempfile.TemporaryDirectory() as directory,
            patch.dict(os.environ, {"DISPLAY": "", "WAYLAND_DISPLAY": ""}),
            patch(
                "subprocess.Popen",
                side_effect=AssertionError("export spawned a subprocess"),
            ),
            patch.object(
                kc.Chart,
                "_repr_html_",
                side_effect=AssertionError("export used the HTML viewer"),
            ),
        ):
            path = self.chart.save(Path(directory) / "native.png", width=420, scale=2)
            png = path.read_bytes()
            self.assertEqual(png[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(struct.unpack(">II", png[16:24]), (840, 440))
            svg = self.chart.save(Path(directory) / "native.svg", width=420).read_text()
            self.assertIn("Rust &lt;export&gt; &amp; labels", svg)
            self.assertIn("<use ", svg)
            self.assertNotIn("<foreignObject", svg)

    def test_missing_values_and_datetime_columns_export(self):
        from datetime import datetime, timezone, timedelta

        chart = kc.Chart(
            data={
                "date": [
                    datetime(2026, 10, 24, tzinfo=timezone.utc) + timedelta(hours=i)
                    for i in range(5)
                ],
                "value": [1.0, None, 3.0, 2.0, 4.0],
            }
        )
        chart = chart.add_series(
            type="line", x=chart.columns.date, y=chart.columns.value
        )
        definition = chart.definition
        definition["axes"][0]["format"] = {"timeZone": "Europe/Stockholm"}
        svg = chart.with_definition(definition).to_bytes(format="svg")
        self.assertIn(b"<path", svg)
        self.assertNotIn(b"NaN", svg)

    def test_transforms_are_computed_in_rust(self):
        definition = self.chart.definition
        definition["series"][0]["transforms"] = [
            {"type": "window", "field": "y", "operation": "mean", "size": 2}
        ]
        smoothed = self.chart.with_definition(definition)
        self.assertNotEqual(
            self.chart.to_bytes(format="svg"), smoothed.to_bytes(format="svg")
        )

    def test_invalid_dimensions_and_formats_fail_without_fallback(self):
        for options in (
            {"width": True},
            {"height": 0},
            {"scale": float("nan")},
            {"scale": 99},
            {"format": "svg", "scale": 2},
            {"format": "pdf"},
        ):
            with self.subTest(options=options), self.assertRaises(ValueError):
                self.chart.to_bytes(**options)

    def test_category_labels_and_print_font_size(self):
        chart = kc.Chart(
            data={"category": ["A & B", "C < D"], "value": [1.0, 2.0]},
            layout={"font_size": 22},
        )
        chart = chart.add_series(
            type="bar", x=chart.columns.category, y=chart.columns.value
        )
        svg = chart.to_bytes(format="svg").decode()
        self.assertIn("A &amp; B", svg)
        self.assertIn("C &lt; D", svg)
        self.assertIn('data-font-size="22.000"', svg)

    def test_builder_point_styles_and_native_presentation_export_together(self):
        base = kc.Chart(data={"x": [0.0, 1.0], "y": [1.0, 2.0]}, height=240)
        chart = base.add_series(
            type="scatter",
            x=base.columns.x,
            y=base.columns.y,
            point_styles=[
                {"color": "#ff0000", "radius": 2},
                {"color": "#0000ff", "radius": 6},
            ],
        )
        decorated = chart.with_native_presentation(
            labels=[
                {
                    "position": {"x": 1, "y": 2, "x_ref": "x", "y_ref": "y"},
                    "text": "Value <2> & units",
                    "size": 18,
                    "color": "#263238",
                    "dy": -8,
                }
            ]
        )
        self.assertNotIn("presentation", chart._snapshot()[0])
        with patch(
            "subprocess.Popen",
            side_effect=AssertionError("native export spawned process"),
        ):
            svg = decorated.to_bytes(format="svg")
            self.assertIn(b"Value &lt;2&gt; &amp; units", svg)
            self.assertIn(b"#ff0000", svg)
            self.assertIn(b"#0000ff", svg)
            png = decorated.to_bytes(
                width=420, scale=2, css=":root{--background:#f2f5f9;--tick-size:15px}"
            )
            self.assertEqual(struct.unpack(">II", png[16:24]), (840, 480))

    def test_styled_svg_and_batch_share_css_and_preserve_snapshot(self):
        import xml.etree.ElementTree as ET

        figure = self.chart.freeze(
            width=640,
            height=300,
            scale=3,
            css="body{font-family:'IBM Plex Mono'} :root{--background:#123456} .kvick-axis-tick-label{font-size:18px;color:#ab3210}",
        )
        before = figure.snapshot()
        with patch(
            "subprocess.Popen", side_effect=AssertionError("SVG spawned a process")
        ):
            svg = figure.to_bytes(format="svg")
            with kc.NativeRenderer(workers=1) as renderer:
                batch = renderer.render_many({"styled": figure}, format="svg")
        self.assertEqual(batch["styled"], svg)
        self.assertEqual(before, figure.snapshot())
        root = ET.fromstring(svg)
        self.assertEqual(root.attrib["viewBox"], "0 0 640 300")
        self.assertIn(b"#123456", svg)
        self.assertIn(b"#ab3210", svg)
        self.assertIn(b'data-font-size="18.000"', svg)
        self.assertIn(b"<use ", svg)
        self.assertNotIn(b"<image", svg)
        changed = figure.to_bytes(format="svg", css=":root{--background:#fedcba}")
        self.assertIn(b"#fedcba", changed)
        self.assertNotEqual(svg, changed)
        self.assertTrue(figure.to_bytes().startswith(b"\x89PNG"))

    def test_css_window_request_selects_native_with_styles(self):
        with (
            patch.dict(os.environ, {}, clear=True),
            patch("kvickchart._native.show", return_value="native") as show,
        ):
            self.assertEqual(self.chart.show(css=".legend{gap:4px}"), "native")
            show.assert_called_once_with(self.chart, wait=False, css=".legend{gap:4px}")


class NativeAdapterContractTests(unittest.TestCase):
    def test_missing_native_module_never_silently_launches_browser(self):
        from kvickchart import _native

        with (
            patch.dict("sys.modules", {"kvickchart._kvickchart_native": None}),
            patch("subprocess.Popen") as process,
            self.assertRaisesRegex(RuntimeError, "kvickchart wheel"),
        ):
            _native.extension()
        process.assert_not_called()
