"""Shared constants and safetensors/int8 helpers for the Haidass tools."""
import json
import struct
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
CACHE = ROOT / ".model-cache"

MODELS = {
    "en": {
        "repo": "DALabCommunity/Haidass-Chat-2.0-146M",
        "dir": "model",
        "language": "en",
        "description": "English everyday chat model",
        "placeholder": "Message in English. Enter to send, Shift+Enter for a new line",
        "defaults": {"temperature": 0.6, "topP": 0.9, "maxNew": 256, "repPenalty": 1.05},
        "examples": [
            "My neighbor's leaf blower started at 6:45 AM on a Sunday. Truly a magical start to the weekend.",
            "I bought 5 movie tickets at 7 dollars each and paid with a 100 dollar bill. How much change do I get?",
            "I have 20 minutes before friends come over and my living room is a mess. Give me a quick triage plan.",
        ],
    },
    "zh": {
        "repo": "DALabCommunity/Haidass-Chat-2.0-146M-zh",
        "dir": "model-zh",
        "language": "zh",
        "description": "中文日常对话模型",
        "placeholder": "输入中文消息，Enter 发送，Shift+Enter 换行",
        "defaults": {"temperature": 0.5, "topP": 0.9, "maxNew": 160, "repPenalty": 1.05},
        "examples": [
            "今天骑车一路绿灯，出门晚了还早到了五分钟。",
            "带了68元出门，买东西花掉19元，还剩多少钱？",
            "替我写条短信，把周六的晚饭改到周日，语气像熟人发的。",
        ],
    },
}


def cache_dir(key):
    return CACHE / key

# Fixed architecture constants for Haidass-Chat-2.0-146M (mirrored in engine/src/lib.rs).
V, H, I, L, NH, HD, RD = 36864, 512, 1664, 31, 8, 64, 32
CANON_K, NGRAM_RANK, NGRAM_ROWS = 3, 64, 234376
BIGRAM_N, TRIGRAM_N = 210938, 23437
NGRAM_INSERT, EOS, IM_START, IM_END, NEWLINE = 2, 0, 36800, 36801, 199
EPS, ROPE_THETA = 1e-5, 10000.0
C = (NH + 2 * NH) * HD  # 1536


def read_safetensors(path):
    with open(path, "rb") as f:
        n = struct.unpack("<Q", f.read(8))[0]
        hdr = json.loads(f.read(n))
        data = f.read()
    out = {}
    for k, v in hdr.items():
        if k == "__metadata__":
            continue
        s, e = v["data_offsets"]
        buf = data[s:e]
        shape, dtype = v["shape"], v["dtype"]
        if dtype == "BF16":
            arr = (np.frombuffer(buf, dtype=np.uint16).astype(np.uint32) << 16).view(np.float32).reshape(shape)
        elif dtype == "I64":
            arr = np.frombuffer(buf, dtype=np.int64).reshape(shape)
        elif dtype == "F32":
            arr = np.frombuffer(buf, dtype=np.float32).reshape(shape)
        else:
            raise ValueError(f"unsupported dtype {dtype} for {k}")
        out[k] = arr
    return out


def quantize_rows(w):
    """Per-row symmetric int8: returns (scales f32, q int8)."""
    w = w.astype(np.float32)
    amax = np.max(np.abs(w), axis=1)
    scales = np.where(amax > 0, amax / 127.0, 1.0).astype(np.float32)
    q = np.clip(np.round(w / scales[:, None]), -127, 127).astype(np.int8)
    return scales, q


class QW:
    """Weight matrix (rows, cols) with optional per-row int8 quantization."""

    def __init__(self, w, quant=True):
        if quant:
            self.s, self.q = quantize_rows(w)
        else:
            self.q, self.s = w.astype(np.float32), None

    def matmul(self, x):
        # x: [..., cols] -> [..., rows]
        if self.s is None:
            return x.astype(np.float32) @ self.q.T
        return (x.astype(np.float32) @ self.q.T.astype(np.float32)) * self.s

    def rows(self, ids):
        if self.s is None:
            return self.q[ids].astype(np.float32)
        return self.q[ids].astype(np.float32) * self.s[ids][:, None]
