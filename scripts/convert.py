#!/usr/bin/env python3
"""Convert Haidass-Chat-2.x-146M safetensors to the browser Wasm engine format.

Output web/<model dir>/: weights.bin (header + per-row int8 weights/scales +
f32 small tensors), tokenizer.json, manifest.json. Tensor order mirrors
engine/src/lib.rs `Weights::parse`.
Usage: python3 scripts/convert.py [--model en|zh|all]
"""
import argparse
import hashlib
import json
import os
import shutil
import struct
import sys
import urllib.request
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from haidass_common import (ROOT, CACHE, MODELS, V, H, I, L, NH, HD, RD,
                            CANON_K, NGRAM_RANK, NGRAM_ROWS, BIGRAM_N, TRIGRAM_N,
                            EOS, read_safetensors, quantize_rows)

MAGIC = 0x44494148  # 'HAID'
VERSION = 1
FILES = ["model.safetensors", "tokenizer.json", "config.json"]


def download(cache: Path, repo: str):
    cache.mkdir(parents=True, exist_ok=True)
    endpoint = os.environ.get("HF_ENDPOINT", "https://hf-mirror.com")
    for name in FILES:
        dst = cache / name
        if dst.exists() and dst.stat().st_size > 0:
            continue
        url = f"{endpoint.rstrip('/')}/{repo}/resolve/main/{name}"
        print(f"downloading {repo}/{name}", file=sys.stderr)
        tmp = dst.with_suffix(dst.suffix + ".part")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 haidass-wasm/1.0"})
        with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
            total = int(r.headers.get("Content-Length") or 0)
            done = 0
            while chunk := r.read(1 << 20):
                f.write(chunk)
                done += len(chunk)
                if total:
                    print(f"\r  {name}: {done/1e6:.1f}/{total/1e6:.1f} MB", end="", file=sys.stderr)
        print(file=sys.stderr)
        tmp.rename(dst)


class Writer:
    def __init__(self, f):
        self.f = f
        self.pos = 0

    def raw(self, b):
        self.f.write(b)
        self.pos += len(b)

    def arr(self, a):
        self.raw(np.ascontiguousarray(a).tobytes())

    def qmat(self, w):
        s, q = quantize_rows(w)
        self.arr(s)
        self.arr(q)


def convert(key: str, cache: Path, out_root: Path):
    spec = MODELS[key]
    cfg = json.loads((cache / "config.json").read_text())
    expect = {
        "vocab_size": V, "hidden_size": H, "intermediate_size": I,
        "num_hidden_layers": L, "num_attention_heads": NH, "num_key_value_heads": NH,
        "rope_theta": 10000.0, "canon_kernel": CANON_K, "ngram_insert_after": 2,
        "ngram_rank": NGRAM_RANK, "ngram_rows": NGRAM_ROWS, "ngram_oov_row": 0,
        "ngram_bigram_entries": BIGRAM_N, "ngram_trigram_entries": TRIGRAM_N,
        "eos_token_id": EOS, "eos_resets_context": True, "head_gate": True,
        "qk_norm": True, "value_residual": True, "partial_rope_frac": 0.5,
        "tie_word_embeddings": True, "depth_ema": False, "xsa": False,
        "dual_tap": False, "attention_delta": False,
        "attention_residual_groups": 0, "repeat_blocks": 1,
        "use_canon": True, "use_ngram": True,
    }
    bad = {k: (cfg.get(k, v), v) for k, v in expect.items() if cfg.get(k, v) != v}
    if bad:
        raise SystemExit(f"{key}: config does not match engine layout: {bad}")

    sd = read_safetensors(cache / "model.safetensors")
    out_dir = out_root / spec["dir"]
    out_dir.mkdir(parents=True, exist_ok=True)
    out = out_dir / "weights.bin"
    print(f"writing {out}", file=sys.stderr)
    with open(out, "wb") as f:
        wr = Writer(f)
        wr.raw(struct.pack("<16I", MAGIC, VERSION, V, H, I, L, NH, HD, RD,
                           CANON_K, NGRAM_RANK, NGRAM_ROWS, BIGRAM_N, TRIGRAM_N, EOS, 0))
        wr.qmat(sd["model.embed_tokens.weight"])
        wr.qmat(sd["model.ngram.table"])
        wr.qmat(sd["model.ngram.proj"])
        wr.arr(sd["model.ngram.bigram_keys"])
        wr.arr(sd["model.ngram.bigram_rows"].astype(np.int32))
        wr.arr(sd["model.ngram.trigram_keys"])
        wr.arr(sd["model.ngram.trigram_rows"].astype(np.int32))
        wr.arr(sd["model.norm.weight"])
        for i in range(L):
            p = f"model.layers.{i}"
            wr.arr(sd[f"{p}.input_layernorm.weight"])
            wr.arr(sd[f"{p}.self_attn.q_norm.weight"])
            wr.arr(sd[f"{p}.self_attn.k_norm.weight"])
            wr.arr(sd[f"{p}.self_attn.canon"])
            wr.qmat(sd[f"{p}.self_attn.w_gate.weight"])
            wr.qmat(sd[f"{p}.self_attn.qkv_proj.weight"])
            wr.qmat(sd[f"{p}.self_attn.o_proj.weight"])
            wr.arr(sd.get(f"{p}.self_attn.value_mix", np.zeros(2, np.float32)))
            wr.arr(sd[f"{p}.post_attention_layernorm.weight"])
            wr.qmat(sd[f"{p}.mlp.gate_up_proj.weight"])
            wr.qmat(sd[f"{p}.mlp.down_proj.weight"])
        size = wr.pos
    shutil.copyfile(cache / "tokenizer.json", out_dir / "tokenizer.json")
    digest = hashlib.sha256()
    with open(out, "rb") as f:
        while chunk := f.read(1 << 20):
            digest.update(chunk)
    manifest = {
        "key": key,
        "name": spec["repo"].split("/")[-1],
        "repo": spec["repo"],
        "language": spec["language"],
        "description": spec["description"],
        "placeholder": spec["placeholder"],
        "defaults": spec["defaults"],
        "examples": spec["examples"],
        "quantization": "int8 per-row symmetric",
        "layoutVersion": VERSION,
        "weightsBytes": size,
        "weightsId": digest.hexdigest()[:16],
        "maxSeq": 2048,
    }
    (out_dir / "manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2))
    print(f"{key}: {size/1e6:.1f} MB -> {out_dir}", file=sys.stderr)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", choices=[*MODELS, "all"], default="all")
    ap.add_argument("--cache", default=str(CACHE))
    ap.add_argument("--out", default=str(ROOT / "web"))
    args = ap.parse_args()
    keys = list(MODELS) if args.model == "all" else [args.model]
    for key in keys:
        cache = Path(args.cache) / key
        download(cache, MODELS[key]["repo"])
        convert(key, cache, Path(args.out))


if __name__ == "__main__":
    main()
