#!/usr/bin/env python3
"""Build the public Hebrew DAT website shell.

The semantic model is private and is uploaded separately to Cloudflare R2
by the GitHub Actions workflow. No model files are copied into Pages assets.
"""
from pathlib import Path
import shutil

ROOT = Path(__file__).parent
OUT = ROOT / "dist"

# Remove any leftovers from older builds, including previously public model files.
if OUT.exists():
    shutil.rmtree(OUT)
OUT.mkdir(parents=True, exist_ok=True)

(OUT / "index.html").write_bytes((ROOT / "index.html").read_bytes())
print("Build complete. Public site shell only; semantic model remains private in R2.")
