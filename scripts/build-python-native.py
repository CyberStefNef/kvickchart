#!/usr/bin/env python3
"""Build the native wheel for this machine; --window also builds the standalone window program."""

import argparse
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument(
    "--window", action="store_true", help="also build the standalone window executable"
)
parser.add_argument("--out", type=Path, default=root / "dist/python")
args = parser.parse_args()
subprocess.run(["node", "scripts/check-versions.mjs"], cwd=root, check=True)
subprocess.run(
    [
        "uvx",
        "maturin@1.16.0",
        "build",
        "--locked",
        "--release",
        "--out",
        str(args.out),
    ],
    cwd=root / "packages/python",
    check=True,
)
if args.window:
    subprocess.run(
        [
            "cargo",
            "build",
            "--locked",
            "--release",
            "--features",
            "native-window",
            "--bin",
            "kvickchart-native",
        ],
        cwd=root,
        check=True,
    )
