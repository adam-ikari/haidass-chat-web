#!/usr/bin/env python3
"""Numpy reference implementation of Haidass-Chat-2.0-146M (fp32 math).

Follows the official modeling_haidass.py; used to validate the WASM engine and
the int8 conversion. Run: python3 scripts/reference.py [--f32] [--quant]
"""
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from haidass_common import (cache_dir, V, H, I, L, NH, HD, RD, NGRAM_INSERT,
                            EOS, IM_START, IM_END, EPS, ROPE_THETA,
                            read_safetensors, QW)


class Model:
    def __init__(self, quant=True, key="en", path=None):
        path = path or cache_dir(key) / "model.safetensors"
        sd = read_safetensors(path)
        self.embed = QW(sd["model.embed_tokens.weight"], quant)
        self.layers = []
        for i in range(L):
            p = f"model.layers.{i}"
            self.layers.append({
                "in_norm": sd[f"{p}.input_layernorm.weight"],
                "post_norm": sd[f"{p}.post_attention_layernorm.weight"],
                "q_norm": sd[f"{p}.self_attn.q_norm.weight"],
                "k_norm": sd[f"{p}.self_attn.k_norm.weight"],
                "canon": sd[f"{p}.self_attn.canon"].astype(np.float32),
                "w_gate": QW(sd[f"{p}.self_attn.w_gate.weight"], quant),
                "qkv": QW(sd[f"{p}.self_attn.qkv_proj.weight"], quant),
                "o": QW(sd[f"{p}.self_attn.o_proj.weight"], quant),
                "gate_up": QW(sd[f"{p}.mlp.gate_up_proj.weight"], quant),
                "down": QW(sd[f"{p}.mlp.down_proj.weight"], quant),
                "value_mix": (sd[f"{p}.self_attn.value_mix"].astype(np.float32)
                              if i > 0 else None),
            })
        self.norm = sd["model.norm.weight"]
        self.ngram_table = QW(sd["model.ngram.table"], quant)
        self.ngram_proj = QW(sd["model.ngram.proj"], quant)
        self.bigram_keys = sd["model.ngram.bigram_keys"]
        self.bigram_rows = sd["model.ngram.bigram_rows"]
        self.trigram_keys = sd["model.ngram.trigram_keys"]
        self.trigram_rows = sd["model.ngram.trigram_rows"]
        self.inv_freq = 1.0 / (ROPE_THETA ** (np.arange(0, RD, 2, dtype=np.float32) / RD))

    @staticmethod
    def rms(x, w):
        f = x.astype(np.float32)
        return f * (1.0 / np.sqrt(np.mean(f * f, axis=-1, keepdims=True) + EPS)) * w.astype(np.float32)

    def _lookup(self, keys, rows, q):
        i = min(int(np.searchsorted(keys, q, side="left")), len(keys) - 1)
        return int(rows[i]) if keys[i] == q else 0

    def _ngram_rows(self, ids, boundary, m1, m2):
        T = len(ids)
        out = np.zeros(T, dtype=np.int64)
        for t in range(T):
            bi = 0
            if m1[t] > 0 and t >= 1:
                bi = self._lookup(self.bigram_keys, self.bigram_rows,
                                  np.int64(ids[t - 1]) * V + int(ids[t]))
            tri = 0
            if m2[t] > 0 and t >= 2:
                tri = self._lookup(self.trigram_keys, self.trigram_rows,
                                   (np.int64(ids[t - 2]) * V + int(ids[t - 1])) * V + int(ids[t]))
            out[t] = tri if tri != 0 else bi
        return out

    def logits_all(self, ids):
        ids = np.asarray(ids, dtype=np.int64)
        T = len(ids)
        boundary = np.zeros(T, dtype=bool)
        boundary[0] = True
        boundary[1:] = ids[:-1] == EOS
        seg = np.cumsum(boundary) - 1
        pos = np.zeros(T, dtype=np.float32)
        starts = np.maximum.accumulate(np.where(boundary, np.arange(T), 0))
        pos = (np.arange(T) - starts).astype(np.float32)
        m1 = (~boundary).astype(np.float32)
        m2 = (~(boundary | np.concatenate(([True], boundary[:-1])))).astype(np.float32)

        f = pos[:, None] * self.inv_freq[None, :]
        cos, sin = np.cos(f)[:, None, :], np.sin(f)[:, None, :]

        def rope(t):  # t: [T, NH, HD]
            a, b = t[..., :16].astype(np.float32), t[..., 16:32].astype(np.float32)
            rot = np.concatenate([a * cos - b * sin, a * sin + b * cos], axis=-1)
            return np.concatenate([rot, t[..., 32:].astype(np.float32)], axis=-1)

        h = self.embed.rows(ids)
        ngram_feat = self.ngram_proj.matmul(
            self.ngram_table.rows(self._ngram_rows(ids, boundary, m1, m2)))

        v_first = None
        for li, lay in enumerate(self.layers):
            if li == NGRAM_INSERT:
                h = h + ngram_feat
            xn = self.rms(h, lay["in_norm"])
            qkv = lay["qkv"].matmul(xn)
            w = lay["canon"]
            s1 = np.concatenate([np.zeros((1, qkv.shape[1]), np.float32), qkv[:-1]]) * m1[:, None]
            s2 = np.concatenate([np.zeros((2, qkv.shape[1]), np.float32), qkv[:-2]]) * m2[:, None]
            qkv = qkv + qkv * w[:, 0] + s1 * w[:, 1] + s2 * w[:, 2]
            q = self.rms(qkv[:, : NH * HD].reshape(T, NH, HD), lay["q_norm"])
            k = self.rms(qkv[:, NH * HD: 2 * NH * HD].reshape(T, NH, HD), lay["k_norm"])
            v = qkv[:, 2 * NH * HD:].reshape(T, NH, HD)
            q, k = rope(q), rope(k)
            if li == 0:
                v_first = v
            else:
                mix = lay["value_mix"]
                v = mix[0] * v + mix[1] * v_first
            o = np.zeros((T, NH, HD), dtype=np.float32)
            for t in range(T):
                js = np.nonzero(seg[: t + 1] == seg[t])[0]
                scores = np.einsum("jhd,hd->hj", k[js], q[t]) / np.sqrt(HD)
                scores -= scores.max(axis=1, keepdims=True)
                p = np.exp(scores)
                p /= p.sum(axis=1, keepdims=True)
                o[t] = np.einsum("hj,jhd->hd", p, v[js])
            gate = 1.0 / (1.0 + np.exp(-lay["w_gate"].matmul(xn)))
            o = o * gate[:, :, None]
            h = h + lay["o"].matmul(o.reshape(T, NH * HD))
            xm = self.rms(h, lay["post_norm"])
            gu = lay["gate_up"].matmul(xm)
            g, u = gu[:, :I], gu[:, I:]
            h = h + lay["down"].matmul((g / (1.0 + np.exp(-g))) * u)
        h = self.rms(h, self.norm)
        return self.embed.matmul(h)


def main():
    from tokenizers import Tokenizer

    key = "zh" if "--zh" in sys.argv else "en"
    cdir = cache_dir(key)
    tok = Tokenizer.from_file(str(cdir / "tokenizer.json"))
    user = ("带了68元出门，买东西花掉19元，还剩多少钱？" if key == "zh"
            else "What is 3 - 5?")
    prompt = f"<|im_start|>user\n{user}<|im_end|>\n<|im_start|>assistant\n"
    ids = tok.encode(prompt, add_special_tokens=False).ids
    quant = "--f32" not in sys.argv
    m = Model(quant=quant, key=key)
    print(f"{key} quant={quant} prompt ids={ids}", file=sys.stderr)
    gen = []
    while len(gen) < 60:
        logits = m.logits_all(ids + gen)[-1]
        logits[IM_START] = -np.inf
        logits[36802:] = -np.inf
        nxt = int(logits.argmax())
        if nxt in (EOS, IM_END):
            break
        gen.append(nxt)
    print(repr(tok.decode(gen)))


if __name__ == "__main__":
    main()
