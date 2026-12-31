#!/usr/bin/env python3
"""Build the Hebrew DAT site and prepare the public Hebrew Word2Vec assets.

The upstream model is Apache-2.0 licensed. The 68 MB float16 matrix is split
into Pages-compatible files; the word list is packaged as ZIP for delivery.
"""
from pathlib import Path
import json
import hashlib
import struct
import urllib.request
import zipfile

ROOT = Path(__file__).parent
OUT = ROOT / "dist"
ASSETS = OUT / "assets"
OUT.mkdir(parents=True, exist_ok=True)
ASSETS.mkdir(parents=True, exist_ok=True)

BASE = "https://github.com/on404/BreakTheFun_Semantle/releases/download/word-model-v1/"
SOURCES = {
    "words": BASE + "hebrew_w2v_words.txt",
    "vectors": BASE + "hebrew_w2v_vectors.npy",
    "license": BASE + "LICENSE-Apache-2.0.txt",
}
EXPECTED_SHA256 = {
    "words": "ce387872ec6a6cebffee13c3abe317cdc79f6bfb5e0c6ad2e643cb9c1a9af643",
    "vectors": "eb315e22d710cba44c84960abea4f53347d117aa73c08af639c2687c15db0d23",
}

def download(url, target):
    print("Downloading", url)
    request = urllib.request.Request(url, headers={"User-Agent": "Hebrew-DAT-Cloudflare-Build"})
    with urllib.request.urlopen(request, timeout=180) as response:
        data = response.read()
    expected = EXPECTED_SHA256.get("words" if target.name == "hebrew_w2v_words.txt" else "vectors" if target.name == "hebrew_w2v_vectors.npy" else "")
    if expected and hashlib.sha256(data).hexdigest() != expected:
        raise RuntimeError("SHA-256 verification failed for " + target.name)
    target.write_bytes(data)
    print("Saved and verified", target.name, len(data), "bytes")
    return data

# Copy the website shell.
(OUT / "index.html").write_bytes((ROOT / "index.html").read_bytes())

# Download and ZIP the word list. Preserve every row and its original order.
words_txt = ROOT / "hebrew_w2v_words.txt"
words = download(SOURCES["words"], words_txt)
with zipfile.ZipFile(ASSETS / "words.zip", "w", compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zf:
    zf.writestr("hebrew_w2v_words.txt", words)
words_txt.unlink()

# Read the NPY header and keep the original float16 matrix bytes unchanged.
npy_path = ROOT / "hebrew_w2v_vectors.npy"
npy = download(SOURCES["vectors"], npy_path)
if npy[:6] != b"\x93NUMPY":
    raise RuntimeError("The vector download is not a valid NumPy file")
major, minor = npy[6], npy[7]
if major == 1:
    header_len = struct.unpack("<H", npy[8:10])[0]
    data_start = 10 + header_len
elif major in (2, 3):
    header_len = struct.unpack("<I", npy[8:12])[0]
    data_start = 12 + header_len
else:
    raise RuntimeError("Unsupported NPY format version")
header = npy[10:data_start].decode("latin1")
if "'descr': '<f2'" not in header and '"descr": "<f2"' not in header:
    raise RuntimeError("Expected little-endian float16 vectors")
if "(341105, 100)" not in header:
    raise RuntimeError("Unexpected vector matrix dimensions: " + header)
matrix = npy[data_start:]
expected = 341105 * 100 * 2
if len(matrix) != expected:
    raise RuntimeError(f"Vector data length mismatch: {len(matrix)} != {expected}")
npy_path.unlink()

# Pages has a per-file upload limit; four chunks remain below it.
chunk_size = 18 * 1024 * 1024
chunks = []
for offset in range(0, len(matrix), chunk_size):
    part = matrix[offset:offset + chunk_size]
    name = f"vectors-{len(chunks):02d}.bin"
    (ASSETS / name).write_bytes(part)
    chunks.append({"file": name, "bytes": len(part)})

(ASSETS / "manifest.json").write_text(json.dumps({
    "dimensions": 100,
    "wordCount": 341105,
    "dtype": "float16-le",
    "chunks": chunks
}, ensure_ascii=False, indent=2), encoding="utf-8")

license_data = download(SOURCES["license"], OUT / "LICENSE-Apache-2.0.txt")
(OUT / "NOTICE.md").write_text(
    "Hebrew Word2Vec model: Iddo Yadlin, trained on Hebrew Wikipedia. "
    "The upstream model is distributed under the Apache License 2.0. "
    "The original release files are used without changing vector order or values.\n",
    encoding="utf-8"
)
print("Build complete. Words:", len(words.splitlines()), "vector bytes:", len(matrix), "chunks:", len(chunks))
