"""Direct Rust export and a browser-free native window adapter."""

import json
import math
import struct
import subprocess
import sys


def extension():
    try:
        from importlib import import_module

        _kvickchart_native = import_module("._kvickchart_native", __package__)
    except ImportError as error:
        raise RuntimeError(
            "Native rendering needs a kvickchart wheel built for this platform. Reinstall the supported platform wheel or build it with scripts/build-python-native.py. For explicit browser compatibility, use save(..., backend='browser')."
        ) from error
    if getattr(_kvickchart_native, "API_VERSION", None) != 3:
        raise RuntimeError(
            "Native rendering API mismatch. Reinstall the matching kvickchart platform wheel."
        )
    return _kvickchart_native


def size(chart, width, height, scale):
    height = chart.height if height is None else height
    if (
        isinstance(width, bool)
        or not isinstance(width, int)
        or not 200 <= width <= 8192
    ):
        raise ValueError("width must be an integer between 200 and 8192")
    if (
        isinstance(height, bool)
        or not isinstance(height, int)
        or not 80 <= height <= 8192
    ):
        raise ValueError("height must be an integer between 80 and 8192")
    if (
        isinstance(scale, bool)
        or not isinstance(scale, (float, int))
        or not math.isfinite(scale)
        or not 0 < scale <= 8
        or width * height * scale**2 > 64_000_000
    ):
        raise ValueError(
            "scale must be in (0, 8], with at most 64 million output pixels"
        )
    return width, height


def render(chart, *, format, width, height, scale, css=None):
    if format not in ("png", "svg"):
        raise ValueError("format must be png or svg")
    width, height = size(chart, width, height, scale)
    if format == "svg" and scale != 1:
        raise ValueError("SVG uses logical dimensions; scale only applies to PNG")
    metadata, blob = chart._snapshot()
    engine = extension()
    if format == "png":
        return engine.render_css(
            json.dumps(metadata, allow_nan=False),
            blob,
            css or "",
            width,
            height,
            float(scale),
        )
    if getattr(engine, "SVG_API_VERSION", None) != 1:
        raise RuntimeError(
            "Styled SVG export needs the updated matching kvickchart platform wheel"
        )
    return engine.render_css(
        json.dumps(metadata, allow_nan=False),
        blob,
        css or "",
        width,
        height,
        float(scale),
        format,
    )


class NativeDisplay:
    def __init__(self, process):
        self.process = process

    def close(self):
        if self.process.poll() is None:
            self.process.terminate()
            self.process.wait(timeout=5)


def show(chart, *, wait=False, css=None):
    extension()  # Fail in the caller instead of losing the error in the child.
    width, height = size(chart, getattr(chart, "width", 1000), None, 1)
    metadata, blob = chart._snapshot()
    metadata["nativeCss"] = css or ""
    encoded = json.dumps(metadata, allow_nan=False).encode()
    if len(encoded) > 16_777_216:
        raise ValueError("Native window metadata exceeds 16 MiB")
    process = subprocess.Popen(
        [sys.executable, "-m", "kvickchart._native_window", str(width), str(height)],
        stdin=subprocess.PIPE,
    )
    try:
        process.stdin.write(struct.pack(">Q", len(encoded)))
        process.stdin.write(encoded)
        process.stdin.write(blob)
        process.stdin.close()
    except BaseException:
        process.terminate()
        process.wait()
        raise
    handle = NativeDisplay(process)
    if wait:
        code = process.wait()
        if code:
            raise RuntimeError(
                f"Native window exited with status {code}; see its error output"
            )
    return handle
