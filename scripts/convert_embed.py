#!/usr/bin/env python3
"""Download and stage the browser-local embedding models used by vector memory.

Output web/model-embed-<lang>/ with static model files and manifest.json.
The browser caches these files in Cache Storage like the chat model and loads
them locally through Transformers.js (no remote model requests at runtime).
Usage: python3 scripts/convert_embed.py [--model zh|en|all]
"""
import argparse
import json
import os
import shutil
import sys
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from haidass_common import ROOT, CACHE

EMBED_MODELS = {
    "zh": {
        "repo": "Xenova/bge-small-zh-v1.5",
        "dir": "model-embed-zh",
        "sourceId": "bge-small-zh-v1.5",
        "dim": 512,
        "queryPrefix": "为这个句子生成表示以用于检索相关文章：",
        "files": [
            "config.json",
            "tokenizer.json",
            "tokenizer_config.json",
            "special_tokens_map.json",
            "onnx/model_quantized.onnx",
        ],
    },
    "en": {
        "repo": "Xenova/bge-small-en-v1.5",
        "dir": "model-embed-en",
        "sourceId": "bge-small-en-v1.5",
        "dim": 384,
        "queryPrefix": "Represent this sentence for searching relevant passages: ",
        "files": [
            "config.json",
            "tokenizer.json",
            "tokenizer_config.json",
            "special_tokens_map.json",
            "onnx/model_quantized.onnx",
        ],
    },
}


def download(cache: Path, repo: str, name: str):
    dst = cache / name
    if dst.exists() and dst.stat().st_size > 0:
        return
    dst.parent.mkdir(parents=True, exist_ok=True)
    endpoint = os.environ.get("HF_ENDPOINT", "https://hf-mirror.com")
    url = f"{endpoint.rstrip('/')}/{repo}/resolve/main/{name}"
    print(f"downloading {repo}/{name}", file=sys.stderr)
    tmp = dst.with_suffix(dst.suffix + ".part")
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 haidass-wasm/1.0"})
    with urllib.request.urlopen(req, timeout=180) as r, open(tmp, "wb") as f:
        total = int(r.headers.get("Content-Length") or 0)
        done = 0
        while chunk := r.read(1 << 20):
            f.write(chunk)
            done += len(chunk)
            if total:
                print(f"\r  {name}: {done/1e6:.1f}/{total/1e6:.1f} MB", end="", file=sys.stderr)
    print(file=sys.stderr)
    tmp.rename(dst)


def convert(key: str, cache_root: Path, out_root: Path):
    spec = EMBED_MODELS[key]
    cache = cache_root / f"embed-{key}"
    out_dir = out_root / spec["dir"]
    out_dir.mkdir(parents=True, exist_ok=True)

    files = []
    total = 0
    for name in spec["files"]:
        download(cache, spec["repo"], name)
        src = cache / name
        dst = out_dir / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        size = src.stat().st_size
        total += size
        files.append({"path": name, "bytes": size})

    manifest = {
        "version": 1,
        "key": key,
        "modelId": spec["dir"],
        "sourceId": spec["sourceId"],
        "repo": spec["repo"],
        "dim": spec["dim"],
        "queryPrefix": spec["queryPrefix"],
        "dtype": "q8",
        "files": files,
        "totalBytes": total,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    print(f"{key}: embedding model {total/1e6:.1f} MB -> {out_dir}", file=sys.stderr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=[*EMBED_MODELS, "all"], default="all")
    ap.add_argument("--cache", default=str(CACHE))
    ap.add_argument("--out", default=str(ROOT / "web"))
    args = ap.parse_args()
    keys = list(EMBED_MODELS) if args.model == "all" else [args.model]
    for key in keys:
        convert(key, Path(args.cache), Path(args.out))


if __name__ == "__main__":
    main()
