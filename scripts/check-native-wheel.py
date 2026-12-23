#!/usr/bin/env python3
"""Install the release wheel outside the checkout and prove headless native export."""

import argparse
import json
import os
from pathlib import Path
import subprocess
import tempfile
import venv
import zipfile

parser = argparse.ArgumentParser()
parser.add_argument("wheel", type=Path)
parser.add_argument(
    "--platform", help="required wheel platform tag, such as manylinux_2_28_x86_64"
)
args = parser.parse_args()
wheel = args.wheel.resolve()
if args.platform and not wheel.name.endswith(f"-cp310-abi3-{args.platform}.whl"):
    raise SystemExit(f"Expected a cp310-abi3-{args.platform} wheel, got {wheel.name}")
if not wheel.name.startswith("kvickchart-"):
    raise SystemExit("Only the single kvickchart distribution is releasable")
with zipfile.ZipFile(wheel) as archive:
    names = archive.namelist()
    contract = json.loads(archive.read("kvickchart/_compatibility.json"))
    assert "kvickchart/_native_spec.py" not in names, "obsolete parallel builder shipped"
    for license_name in [
        "LICENSE-Kvickchart.txt",
        "OFL.txt",
        "OFL-IBMPlexMono.txt",
        "OFL-NotoSans.txt",
        "LICENSE-APACHE-AnyRender.txt",
        "THIRD_PARTY_NOTICES.txt",
    ]:
        assert any(n.endswith("/" + license_name) for n in names), (
            f"Missing {license_name}"
        )
    assert len([n for n in names if n.endswith((".so", ".pyd"))]) == 1
    # One distribution carries the web viewer too; a wheel rebuilt from an
    # sdist that lost the gitignored assets would silently break notebooks.
    assert "kvickchart/viewer.js" in names, "web viewer missing"
    assert not any(n.startswith("kvickchart/assets/") for n in names), (
        "unused viewer worker shipped"
    )
    assert not any("__pycache__/" in n or n.endswith(".pyc") for n in names), (
        "bytecode caches shipped"
    )
    metadata = archive.read(
        next(n for n in names if n.endswith(".dist-info/METADATA"))
    ).decode()
    assert "\n# KvickChart for Python" in metadata, "wrong long description"
    assert not any(
        n.endswith((".vsix", ".jar", ".class")) or n.startswith("extensions/")
        for n in names
    ), "IDE extension assets must ship through their marketplaces"

with tempfile.TemporaryDirectory(prefix="kvickchart-native-release-") as directory:
    temporary = Path(directory)
    environment = temporary / "venv"
    venv.EnvBuilder(with_pip=True).create(environment)
    python = environment / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    subprocess.run(
        [
            str(python),
            "-I",
            "-m",
            "pip",
            "install",
            "--no-index",
            "--find-links",
            str(wheel.parent),
            str(wheel),
        ],
        cwd=temporary,
        check=True,
    )
    code = r"""
import json, math, struct, sys, zlib
from array import array
from pathlib import Path
from unittest.mock import patch
import kvickchart as kc
from kvickchart import _kvickchart_native as engine
assert Path(kc.__file__).resolve().is_relative_to(Path(sys.prefix).resolve())
assert engine.API_VERSION == EXPECTED_API
from importlib.metadata import version
assert kc.__version__ == version("kvickchart")
assert not any(name in sys.modules for name in ("numpy", "pandas", "plotly", "playwright", "IPython"))
chart = kc.Chart(data={"x": array("d", [0,1,2,3]), "y": array("d", [1,3,math.nan,2])})
chart = chart.add_series(type="line", x=chart.columns.x, y=chart.columns.y, color="#2563eb")
job = chart.freeze(width=420, height=240, scale=2, css=".kvick-chart{--kvick-background:#123456}.kvick-axis-tick-label{font-size:15px}")
with patch("subprocess.Popen", side_effect=AssertionError("export spawned process")):
    png = job.to_bytes()
    assert struct.unpack(">II", png[16:24]) == (840,480)
    # First pixel has no left/up predictor regardless of PNG filter choice.
    chunks, offset = [], 8
    while offset < len(png):
        length = struct.unpack(">I", png[offset:offset+4])[0]
        if png[offset+4:offset+8] == b"IDAT": chunks.append(png[offset+8:offset+8+length])
        offset += 12 + length
    raw = zlib.decompress(b"".join(chunks))
    assert raw[1:5] == bytes([0x12,0x34,0x56,255])
    plot = job.measure_layout()["plot"]
    assert plot["width"] > 0
    width = struct.unpack(">I",png[16:20])[0]
    assert png[24:26] == bytes([8,6])
    stride = width * 4
    previous = bytearray(stride)
    target_x, target_y = int((plot["x"]+1)*2), int((plot["y"]+1)*2)
    for row in range(target_y+1):
        start = row*(stride+1)
        kind = raw[start]
        current = bytearray(raw[start+1:start+1+stride])
        for i in range(stride):
            left, up, upper_left = (current[i-4] if i>=4 else 0), previous[i], (previous[i-4] if i>=4 else 0)
            if kind == 1: predictor = left
            elif kind == 2: predictor = up
            elif kind == 3: predictor = (left+up)//2
            elif kind == 4:
                candidate = left+up-upper_left
                distances = [abs(candidate-left),abs(candidate-up),abs(candidate-upper_left)]
                predictor = [left,up,upper_left][distances.index(min(distances))]
            else: predictor = 0
            current[i] = (current[i]+predictor)&255
        previous = current
    assert current[target_x*4:target_x*4+4] == bytes([0x12,0x34,0x56,255]), "CSS background did not reach the renderer surface"
    with kc.NativeRenderer(workers=1) as renderer:
        assert renderer.render_many({"chart":job})["chart"] == png
    assert b"<svg" in chart.to_bytes(format="svg",width=420)
    svg = job.to_bytes(format="svg")
    assert b"#123456" in svg, "stored SVG stylesheet was ignored"
    assert b"<use " in svg, "SVG must use portable shaped glyph outlines"
    with kc.NativeRenderer(workers=1) as renderer:
        assert renderer.render_many({"chart":job}, format="svg")["chart"] == svg
    metadata, data = job.snapshot()
    metadata["definition"]["axes"] = []
    try: engine.render_css(json.dumps(metadata),data,"",420,240,1)
    except ValueError: pass
    else: raise AssertionError("malformed axes accepted")
assert not any(name in sys.modules for name in ("plotly","playwright"))
print(json.dumps({"native_api":engine.API_VERSION,"headless_png":True,"css_background":True,"batch_matches_serial":True,"svg":True,"malformed_input_rejected":True}))
""".replace("EXPECTED_API", str(contract["nativeApi"]))
    subprocess.run([str(python), "-I", "-c", code], cwd=temporary, check=True)
