"""Native snapshots and bounded, reusable Rust image export workers.

This module does not import Plotly, Pandas, NumPy or a browser runtime.
"""

import copy
import json
import time
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path


__all__ = ["NativeFigure", "NativeRenderer", "BatchRenderError"]


@dataclass
class NativeFigure:
    """An offline native snapshot, reusable across PNG/SVG exports."""

    _metadata: dict
    _data: bytes
    width: int
    height: int
    scale: float
    css: str
    audit: dict

    def snapshot(self):
        return copy.deepcopy(self._metadata), self._data

    _snapshot = snapshot

    def measure_layout(self):
        """Measure CSS frame slots in logical pixels without decoding source data."""
        from ._native import extension, size

        size(self, self.width, self.height, self.scale)
        return json.loads(
            extension().measure_layout(
                json.dumps(self._metadata, allow_nan=False),
                self.css,
                self.width,
                self.height,
            )
        )

    def show(self, *, wait=False, css=None):
        from ._native import show

        return show(self, wait=wait, css=self.css + ("\n" + css if css else ""))

    def to_bytes(self, *, format="png", css=None, ignore_css=False):
        from ._native import extension, size

        size(self, self.width, self.height, self.scale)
        metadata = json.dumps(self._metadata, allow_nan=False)
        if format == "png":
            return extension().render_css(
                metadata,
                self._data,
                self.css + ("\n" + css if css else ""),
                self.width,
                self.height,
                self.scale,
            )
        if format == "svg":
            if ignore_css:
                return extension().render(
                    metadata, self._data, self.width, self.height, 1.0, "svg"
                )
            engine = extension()
            if getattr(engine, "SVG_API_VERSION", None) != 1:
                raise RuntimeError(
                    "Styled SVG export needs the updated matching kvickchart platform wheel"
                )
            return engine.render_css(
                metadata,
                self._data,
                self.css + ("\n" + css if css else ""),
                self.width,
                self.height,
                1.0,
                "svg",
            )
        raise ValueError("Native export supports png and svg")

    def save(self, path, *, css=None, ignore_css=False):
        path = Path(path)
        path.write_bytes(
            self.to_bytes(
                format=path.suffix.lower().removeprefix("."),
                css=css,
                ignore_css=ignore_css,
            )
        )
        return path


class BatchRenderError(RuntimeError):
    def __init__(self, failures):
        self.failures = failures
        super().__init__(
            "Native chart export failed: "
            + "; ".join(f"{key}: {value}" for key, value in failures.items())
        )


class NativeRenderer:
    """Export independent charts on persistent Rust threads, preserving input keys.

    memory_limit_mb bounds estimated render working memory and worker caches;
    caller-owned input data and returned image bytes are outside that budget.
    The pool defaults to one worker, releases the GIL and runs no browser or
    child process. Additional workers are opt-in.
    """

    def __init__(self, *, workers=None, memory_limit_mb=512):
        from ._native import extension

        if workers is None:
            workers = 1
        if (
            isinstance(workers, bool)
            or not isinstance(workers, int)
            or not 1 <= workers <= 32
        ):
            raise ValueError("workers must be an integer in [1, 32]")
        if (
            isinstance(memory_limit_mb, bool)
            or not isinstance(memory_limit_mb, int)
            or not 32 <= memory_limit_mb <= 16384
        ):
            raise ValueError("memory_limit_mb must be an integer in [32, 16384]")
        engine = extension()
        if getattr(engine, "BATCH_API_VERSION", None) != 1:
            raise RuntimeError(
                "Native batching needs the updated matching kvickchart platform wheel"
            )
        self._renderer = engine.NativeRenderer(workers, memory_limit_mb)
        self.last_metrics = {}
        self._closed = False

    def render_many(self, figures, *, css=None, format="png"):
        """Render a mapping or sequence of (key, chart) pairs to ordered PNG or SVG bytes.

        NativeFigure dimensions/styles are retained. Ordinary Chart objects use
        their height and a logical width of 1000; use native snapshots to specify
        report dimensions. Failures identify their keys; no fallback is attempted.
        """
        if self._closed:
            raise RuntimeError("Native renderer is closed")
        if format not in ("png", "svg"):
            raise ValueError("Native export supports png and svg")
        if format == "svg":
            from ._native import extension

            if getattr(extension(), "SVG_API_VERSION", None) != 1:
                raise RuntimeError(
                    "Styled SVG export needs the updated matching kvickchart platform wheel"
                )
        start = time.perf_counter()
        items = list(figures.items() if isinstance(figures, Mapping) else figures)
        keys = [key for key, _ in items]
        if any(not isinstance(key, str) for key in keys) or len(set(keys)) != len(keys):
            raise ValueError("Batch keys must be unique strings")
        jobs = []
        for key, chart in items:
            try:
                if isinstance(chart, NativeFigure):
                    metadata, data = chart._metadata, chart._data
                    width, height, scale = chart.width, chart.height, chart.scale
                    style = chart.css
                else:
                    metadata, data = chart._snapshot()
                    width, height, scale, style = 1000, chart.height, 1.0, ""
                if css is not None:
                    style += "\n" + css
                jobs.append(
                    (
                        json.dumps(metadata, allow_nan=False),
                        data,
                        style,
                        width,
                        height,
                        1.0 if format == "svg" else float(scale),
                    )
                )
            except Exception as error:
                raise BatchRenderError({key: str(error)}) from error
        prepared = time.perf_counter() - start
        images, errors, metrics = (
            self._renderer.render_many(jobs, "svg")
            if format == "svg"
            else self._renderer.render_many(jobs)
        )
        self.last_metrics = json.loads(metrics)
        self.last_metrics.update(
            python_prepare_seconds=prepared, total_seconds=time.perf_counter() - start
        )
        failures = {key: error for key, error in zip(keys, errors) if error is not None}
        if failures:
            raise BatchRenderError(failures)
        return dict(zip(keys, images))

    def close(self):
        if not self._closed:
            self._renderer.close()
            self._closed = True

    def __enter__(self):
        if self._closed:
            raise RuntimeError("Native renderer is closed")
        return self

    def __exit__(self, *_):
        self.close()
