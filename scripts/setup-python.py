"""Prepare the example interpreter and optional notebook/VS Code renderer assets."""
from pathlib import Path
import os
import subprocess
import sys
import venv

root = Path(__file__).resolve().parents[1]
environment = root / "examples/python/.venv"
if not environment.is_dir():
    venv.EnvBuilder(with_pip=True).create(environment)
python = environment / ("Scripts/python.exe" if os.name == "nt" else "bin/python")

def run(*args):
    subprocess.run([str(arg) for arg in args], cwd=root, check=True)

if not (root / "node_modules").is_dir():
    run("pnpm", "install", "--frozen-lockfile")
run("node", "scripts/build-python.mjs")
run(python, "-m", "pip", "install", "-e", str(root / "packages/python") + "[notebook,dev,data]")
print("Ready. In VS Code select examples/python/.venv as the interpreter/kernel.")
print("main.py: install the companion VSIX once, then use normal Run or Debug Python File.")
print("main.ipynb: select .venv as kernel and run its cell.")
