"""Native pooling contracts: actual parallel workers, pixels, ordering and failures."""

import importlib.util
import unittest
from unittest.mock import patch

import kvickchart as kc
from kvickchart.native import BatchRenderError, NativeRenderer

HAS_NATIVE = importlib.util.find_spec("kvickchart._kvickchart_native") is not None


@unittest.skipUnless(HAS_NATIVE, "updated native wheel is required")
class NativeBatchTests(unittest.TestCase):
    def test_default_batch_uses_one_worker(self):
        with NativeRenderer() as renderer:
            renderer.render_many(
                {str(i): kc.plot([1.0, 2.0], height=240) for i in range(3)}
            )
            self.assertEqual(renderer.last_metrics["workers"], 1)
            self.assertEqual(renderer.last_metrics["peak_concurrent_jobs"], 1)

    def test_parallel_batch_matches_single_exports_and_reuses_resources(self):
        chart = kc.plot([1.0, 3.0, 2.0], height=240)
        with patch(
            "subprocess.Popen",
            side_effect=AssertionError("native export spawned process"),
        ):
            expected = chart.to_bytes()
            with NativeRenderer(workers=3, memory_limit_mb=128) as pool:
                outputs = pool.render_many({str(i): chart for i in range(12)})
                self.assertEqual(list(outputs), [str(i) for i in range(12)])
                self.assertTrue(all(data == expected for data in outputs.values()))
                self.assertGreater(pool.last_metrics["peak_concurrent_jobs"], 1)
                self.assertLessEqual(
                    pool.last_metrics["peak_estimated_working_bytes"], 128 * 1024 * 1024
                )
                self.assertTrue(
                    any(m["reused_renderer"] for m in pool.last_metrics["jobs"])
                )
                # On a busy computer a worker can get no job, so it has nothing to reuse yet.
                used = {m["worker"] for m in pool.last_metrics["jobs"]}
                pool.render_many({"again": chart})
                again = pool.last_metrics["jobs"][0]
                self.assertEqual(again["reused_renderer"], again["worker"] in used)
            with self.assertRaisesRegex(RuntimeError, "closed"):
                pool.render_many({"closed": chart})

    def test_keyed_failure_has_no_fallback_and_pool_recovers(self):
        large = kc.plot([1.0, 2.0]).freeze(width=1920, height=800, scale=3)
        with NativeRenderer(workers=2, memory_limit_mb=32) as pool:
            with self.assertRaises(BatchRenderError) as raised:
                pool.render_many({"too-large": large})
            self.assertIn("working-memory", raised.exception.failures["too-large"])
            self.assertTrue(
                pool.render_many({"small": kc.plot([1.0, 2.0], height=240)})[
                    "small"
                ].startswith(b"\x89PNG")
            )
            with self.assertRaisesRegex(ValueError, "unique"):
                pool.render_many([("x", large), ("x", large)])

    def test_bad_settings_and_empty_batch(self):
        for options in ({"workers": 0}, {"workers": True}, {"memory_limit_mb": 1}):
            with self.assertRaises(ValueError):
                NativeRenderer(**options)
        with NativeRenderer(workers=1) as pool:
            self.assertEqual(pool.render_many({}), {})
