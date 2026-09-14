import importlib.util
import unittest
from pathlib import Path

SPEC = importlib.util.spec_from_file_location("extract", Path(__file__).parent / "extract_trace.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def handler(kind, ts, x=None, y=None):
    events = [
        {
            "name": "WidgetBaseInputHandler::OnHandleInputEvent",
            "pid": 1,
            "tid": 2,
            "ph": "X",
            "ts": ts,
            "dur": 10,
            "args": {"event": kind},
        }
    ]
    if x is not None:
        events.append(
            {
                "name": "HitTest",
                "pid": 1,
                "tid": 2,
                "ts": ts + 1,
                "args": {"endData": {"nodeId": 3, "nodeName": "CANVAS", "x": x, "y": y}},
            }
        )
    return events


class ExtractionTest(unittest.TestCase):
    def test_delivered_coordinates_capture_release_and_wheel_bursts(self):
        events = [
            {
                "name": "PaintTimingVisualizer::Viewport",
                "pid": 1,
                "args": {"data": {"viewport_rect": [0, 0, 1000, 0, 1000, 800, 0, 800]}},
            }
        ]
        events += handler("MouseDown", 1000000, 300, 250)
        events += handler("MouseMove", 1010000, 400, 300)
        events += handler("MouseUp", 1020000)
        events += handler("MouseWheel", 1030000, 400, 300)
        events += handler("MouseWheel", 1040000, 400, 300)
        events += handler("MouseWheel", 2040000, 400, 300)
        result = MODULE.extract(events, [-80, 40], (100, 50, 800, 500))
        self.assertEqual(result["phases"][0]["events"][0]["x"], 0.25)
        self.assertEqual(result["phases"][0]["events"][0]["y"], 0.4)
        self.assertEqual(result["phases"][0]["events"][1]["buttons"], 1)
        self.assertEqual(result["phases"][0]["events"][2]["buttons"], 0)
        self.assertEqual(result["phases"][0]["events"][2]["at"], 20)
        self.assertEqual(
            [e["deltaY"] for e in result["phases"][0]["events"] if e["type"] == "wheel"],
            [-80, -80, 40],
        )
        self.assertIn("wheel deltas and direction", result["provenance"]["inferred"])

    def test_rejects_capture_without_coordinates(self):
        with self.assertRaisesRegex(ValueError, "no canvas"):
            MODULE.extract(handler("MouseMove", 0), [-80])


if __name__ == "__main__":
    unittest.main()
