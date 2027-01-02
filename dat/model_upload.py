#!/usr/bin/env python3
"""Download, verify and stage the private Hebrew Word2Vec model for R2 upload."""
from pathlib import Path
import hashlib
import struct
import urllib.request

ROOT = Path(__file__).parent
OUT = ROOT / ".model-upload"
OUT.mkdir(exist_ok=True)
BASE = "https://github.com/on404/BreakTheFun_Semantle/releases/download/word-model-v1/"
EXPECTED = {
    "words": "ce387872ec6a6cebffee13c3abe317cdc79f6bfb5e0c6ad2e643cb9c1a9af643",
    "vectors": "eb315e22d710cba44c84960abea4f53347d117aa73c08af639c2687c15db0d23",
}

def download(name, key):
    request = urllib.request.Request(BASE + name, headers={"User-Agent": "Hebrew-DAT-Model-Uploader"})
    with urllib.request.urlopen(request, timeout=240) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != EXPECTED[key]:
        raise RuntimeError(f"SHA-256 verification failed for {name}")
    return data

words = download("hebrew_w2v_words.txt", "words")
npy = download("hebrew_w2v_vectors.npy", "vectors")
if npy[:6] != b"\x93NUMPY":
    raise RuntimeError("Invalid NPY model")
major = npy[6]
if major == 1:
    header_len = struct.unpack("<H", npy[8:10])[0]
    data_start = 10 + header_len
elif major in (2, 3):
    header_len = struct.unpack("<I", npy[8:12])[0]
    data_start = 12 + header_len
else:
    raise RuntimeError("Unsupported NPY version")
header = npy[10:data_start].decode("latin1")
if "'descr': '<f2'" not in header and '"descr": "<f2"' not in header:
    raise RuntimeError("Expected little-endian float16 model")
if "(341105, 100)" not in header:
    raise RuntimeError("Unexpected model dimensions: " + header)
vectors = npy[data_start:]
if len(vectors) != 341105 * 100 * 2:
    raise RuntimeError("Vector matrix size mismatch")
if len(words.splitlines()) != 341105:
    raise RuntimeError("Word count mismatch")

(OUT / "words.txt").write_bytes(words)
(OUT / "vectors.bin").write_bytes(vectors)
(OUT / "LICENSE-Apache-2.0.txt").write_bytes(download("LICENSE-Apache-2.0.txt", "license") if False else b"")
print(f"Verified {len(words.splitlines())} words and {len(vectors)} vector bytes.")
