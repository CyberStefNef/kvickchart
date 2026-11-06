#!/usr/bin/env python3
"""Build the pinned native wheel; standalone window binary is opt-in."""

import argparse
import os
from pathlib import Path
import subprocess

root = Path(__file__).resolve().parents[1]
parser = argparse.ArgumentParser()
parser.add_argument(
    "--window", action="store_true", help="also build the standalone window executable"
)
parser.add_argument("--out", type=Path, default=root / "dist/python")
args = parser.parse_args()
env = dict(os.environ)
env.setdefault("CARGO_TARGET_DIR", str(root / "packages/python-native/target"))
subprocess.run(["node", "scripts/check-python-release.mjs"], cwd=root, check=True)
subprocess.run(
    [
        "uvx",
        "maturin",
        "build",
        "--locked",
        "--release",
        "--out",
        str(args.out),
    ],
    cwd=root / "packages/python",
    env=env,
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
        env=env,
        check=True,
    )
