"""Reusable exports use the same validated Chart source and color boundary."""

import unittest
import kvickchart as kc


class FreezeTests(unittest.TestCase):
    def test_freeze_detaches_source_and_definition_and_preserves_css_defaults(self):
        data = [1.0, 3.0, 2.0]
        chart = kc.plot(data)
        frozen = chart.freeze(
            width=640, height=300, css=".kvick-chart{--kvick-background:blue}"
        )
        before = frozen.snapshot()
        data[0] = 99
        definition = chart.definition
        definition["series"][0]["color"] = [1, 0, 0, 1]
        chart = chart.with_definition(definition)
        self.assertEqual(before, frozen.snapshot())
        self.assertNotIn("background", before[0]["definition"].get("theme", {}))
        self.assertEqual((frozen.width, frozen.height), (640, 300))
        self.assertEqual(frozen.css, ".kvick-chart{--kvick-background:blue}")

    def test_public_colors_share_one_conversion_for_all_builder_paths(self):
        chart = kc.Chart(
            data={"x": [1, 2], "y": [2, 3]},
            theme={"palette": ["red", "rgb(0, 128, 255)"]},
        )
        chart = chart.add_series(
            type="line",
            x=chart.columns.x,
            y=chart.columns.y,
            color="red",
            stroke={"color": "rgba(0, 128, 255, 0.5)"},
        )
        spec = chart.freeze().snapshot()[0]["definition"]
        self.assertEqual(spec["series"][0]["color"], list(kc.color("red")))
        self.assertEqual(
            spec["theme"]["palette"][1], list(kc.color("rgb(0, 128, 255)"))
        )
        self.assertEqual(spec["series"][0]["stroke"]["color"][-1], 0.5)

    def test_freeze_rejects_invalid_export_sizes_and_missing_channels(self):
        chart = kc.plot([1, 2])
        for kwargs in ({"width": True}, {"scale": float("nan")}, {"css": None}):
            with self.assertRaises((ValueError, TypeError)):
                chart.freeze(**kwargs)
        definition = chart.definition
        definition["series"][0]["pointStyleField"] = "missing"
        with self.assertRaisesRegex(ValueError, "missing"):
            chart.with_definition(definition).freeze()
