//! Haidass-Chat-2.0-146M inference engine compiled to WebAssembly (SIMD128).
//!
//! Reimplements the official `modeling_haidass.py` forward pass for this
//! checkpoint: 31-layer decoder (width 512, 8 heads, head_dim 64), QK-norm,
//! partial RoPE (first 32 dims, half-split), per-head sigmoid gate, 3-tap
//! causal Canon convolution on QKV, layer-0 value residual, SwiGLU MLP,
//! layer-2 bigram/trigram lookup memory, tied lm_head, and EOS document
//! boundary resets.
//!
//! Weights binary layout is produced by scripts/convert.py and parsed in the
//! same tensor order by `Weights::parse` below.

use core::ptr;
use std::alloc::{Layout, alloc};
use std::arch::wasm32::*;

const V: usize = 36864;
const H: usize = 512;
const I: usize = 1664;
const L: usize = 31;
const NH: usize = 8;
const HD: usize = 64;
const RD: usize = 32;
const CANON_K: usize = 3;
const C: usize = (NH + 2 * NH) * HD; // 1536
const NGRAM_RANK: usize = 64;
const NGRAM_ROWS: usize = 234376;
const BIGRAM_N: usize = 210938;
const TRIGRAM_N: usize = 23437;
const EOS: u32 = 0;
const NGRAM_INSERT: usize = 2;
const EPS: f32 = 1e-5;
const ROPE_THETA: f32 = 10000.0;

const MAGIC: u32 = 0x44494148;
const VERSION: u32 = 1;

// ---------------------------------------------------------------------------
// SIMD helpers
// ---------------------------------------------------------------------------

/// Dot product of f32 vector x[0..n] with int8 weights q[0..n] (sign-extended).
#[inline(always)]
unsafe fn dot_q8_f32(x: *const f32, q: *const i8, n: usize) -> f32 {
    unsafe {
        let mut a0 = f32x4_splat(0.0);
        let mut a1 = f32x4_splat(0.0);
        let mut a2 = f32x4_splat(0.0);
        let mut a3 = f32x4_splat(0.0);
        let mut i = 0usize;
        while i + 16 <= n {
            let w = v128_load(q.add(i) as *const v128);
            let lo = i16x8_extend_low_i8x16(w);
            let hi = i16x8_extend_high_i8x16(w);
            let w0 = f32x4_convert_i32x4(i32x4_extend_low_i16x8(lo));
            let w1 = f32x4_convert_i32x4(i32x4_extend_high_i16x8(lo));
            let w2 = f32x4_convert_i32x4(i32x4_extend_low_i16x8(hi));
            let w3 = f32x4_convert_i32x4(i32x4_extend_high_i16x8(hi));
            a0 = f32x4_add(a0, f32x4_mul(w0, v128_load(x.add(i) as *const v128)));
            a1 = f32x4_add(a1, f32x4_mul(w1, v128_load(x.add(i + 4) as *const v128)));
            a2 = f32x4_add(a2, f32x4_mul(w2, v128_load(x.add(i + 8) as *const v128)));
            a3 = f32x4_add(a3, f32x4_mul(w3, v128_load(x.add(i + 12) as *const v128)));
            i += 16;
        }
        let s = f32x4_add(f32x4_add(a0, a1), f32x4_add(a2, a3));
        let mut sum = f32x4_extract_lane::<0>(s)
            + f32x4_extract_lane::<1>(s)
            + f32x4_extract_lane::<2>(s)
            + f32x4_extract_lane::<3>(s);
        while i < n {
            sum += *x.add(i) * (*q.add(i) as f32);
            i += 1;
        }
        sum
    }
}

/// Dot product of bf16 row a[0..n] with f32 vector b[0..n].
#[inline(always)]
unsafe fn dot_bf16_f32(a: *const u16, b: *const f32, n: usize) -> f32 {
    unsafe {
        let mut acc = f32x4_splat(0.0);
        let mut i = 0usize;
        while i + 8 <= n {
            let w = v128_load(a.add(i) as *const v128);
            let lo = u32x4_shl(u32x4_extend_low_u16x8(w), 16);
            let hi = u32x4_shl(u32x4_extend_high_u16x8(w), 16);
            acc = f32x4_add(acc, f32x4_mul(lo, v128_load(b.add(i) as *const v128)));
            acc = f32x4_add(acc, f32x4_mul(hi, v128_load(b.add(i + 4) as *const v128)));
            i += 8;
        }
        let mut sum = f32x4_extract_lane::<0>(acc)
            + f32x4_extract_lane::<1>(acc)
            + f32x4_extract_lane::<2>(acc)
            + f32x4_extract_lane::<3>(acc);
        while i < n {
            sum += bf16_to_f32(*a.add(i)) * *b.add(i);
            i += 1;
        }
        sum
    }
}

/// acc[0..n] += scalar * bf16_row[0..n]
#[inline(always)]
unsafe fn axpy_bf16(acc: *mut f32, row: *const u16, scalar: f32, n: usize) {
    unsafe {
        let sv = f32x4_splat(scalar);
        let mut i = 0usize;
        while i + 8 <= n {
            let w = v128_load(row.add(i) as *const v128);
            let lo = u32x4_shl(u32x4_extend_low_u16x8(w), 16);
            let hi = u32x4_shl(u32x4_extend_high_u16x8(w), 16);
            let a0 = v128_load(acc.add(i) as *const v128);
            let a1 = v128_load(acc.add(i + 4) as *const v128);
            v128_store(acc.add(i) as *mut v128, f32x4_add(a0, f32x4_mul(lo, sv)));
            v128_store(acc.add(i + 4) as *mut v128, f32x4_add(a1, f32x4_mul(hi, sv)));
            i += 8;
        }
        while i < n {
            *acc.add(i) += scalar * bf16_to_f32(*row.add(i));
            i += 1;
        }
    }
}

#[inline(always)]
fn f32_to_bf16(x: f32) -> u16 {
    let bits = x.to_bits();
    let lsb = (bits >> 16) & 1;
    (bits.wrapping_add(0x7fff + lsb) >> 16) as u16
}

#[inline(always)]
fn bf16_to_f32(u: u16) -> f32 {
    f32::from_bits((u as u32) << 16)
}

// ---------------------------------------------------------------------------
// Weight layout
// ---------------------------------------------------------------------------

#[derive(Clone, Copy)]
struct QMat {
    scales: *const f32,
    data: *const i8,
    rows: usize,
    cols: usize,
}

#[derive(Clone, Copy)]
struct LayerW {
    in_norm: *const f32,
    q_norm: *const f32,
    k_norm: *const f32,
    canon: *const f32,
    w_gate: QMat,
    qkv: QMat,
    o: QMat,
    value_mix: *const f32,
    post_norm: *const f32,
    gate_up: QMat,
    down: QMat,
}

struct Weights {
    embed: QMat,
    ngram_table: QMat,
    ngram_proj: QMat,
    bigram_keys: *const i64,
    bigram_rows: *const i32,
    trigram_keys: *const i64,
    trigram_rows: *const i32,
    norm: *const f32,
    layers: Vec<LayerW>,
}

struct Reader {
    base: *const u8,
    len: usize,
    off: usize,
}

impl Reader {
    fn take(&mut self, bytes: usize, align: usize) -> Result<*const u8, i32> {
        let o = self.off;
        if o + bytes > self.len || o % align != 0 {
            return Err(3);
        }
        self.off += bytes;
        Ok(unsafe { self.base.add(o) })
    }
    fn qmat(&mut self, rows: usize, cols: usize) -> Result<QMat, i32> {
        let scales = self.take(rows * 4, 4)? as *const f32;
        let data = self.take(rows * cols, 1)? as *const i8;
        Ok(QMat { scales, data, rows, cols })
    }
    fn f32s(&mut self, n: usize) -> Result<*const f32, i32> {
        Ok(self.take(n * 4, 4)? as *const f32)
    }
    fn i64s(&mut self, n: usize) -> Result<*const i64, i32> {
        Ok(self.take(n * 8, 8)? as *const i64)
    }
    fn i32s(&mut self, n: usize) -> Result<*const i32, i32> {
        Ok(self.take(n * 4, 4)? as *const i32)
    }
}

impl Weights {
    fn clone_shared(&self) -> Weights {
        Weights {
            embed: self.embed,
            ngram_table: self.ngram_table,
            ngram_proj: self.ngram_proj,
            bigram_keys: self.bigram_keys,
            bigram_rows: self.bigram_rows,
            trigram_keys: self.trigram_keys,
            trigram_rows: self.trigram_rows,
            norm: self.norm,
            layers: self.layers.clone(),
        }
    }

    unsafe fn parse(base: *const u8, len: usize) -> Result<Weights, i32> {
        if base.is_null() || len < 64 {
            return Err(1);
        }
        let h = unsafe { std::slice::from_raw_parts(base, 64) };
        let f = |i: usize| -> u32 { u32::from_le_bytes([h[i * 4], h[i * 4 + 1], h[i * 4 + 2], h[i * 4 + 3]]) };
        if f(0) != MAGIC || f(1) != VERSION {
            return Err(2);
        }
        let expect = [V, H, I, L, NH, HD, RD, CANON_K, NGRAM_RANK, NGRAM_ROWS, BIGRAM_N, TRIGRAM_N, EOS as usize, 0];
        for (i, &e) in expect.iter().enumerate() {
            if f(2 + i) as usize != e {
                return Err(6);
            }
        }
        let mut r = Reader { base, len, off: 64 };
        let embed = r.qmat(V, H)?;
        let ngram_table = r.qmat(NGRAM_ROWS, NGRAM_RANK)?;
        let ngram_proj = r.qmat(H, NGRAM_RANK)?;
        let bigram_keys = r.i64s(BIGRAM_N)?;
        let bigram_rows = r.i32s(BIGRAM_N)?;
        let trigram_keys = r.i64s(TRIGRAM_N)?;
        let trigram_rows = r.i32s(TRIGRAM_N)?;
        let norm = r.f32s(H)?;
        let mut layers = Vec::with_capacity(L);
        for _ in 0..L {
            layers.push(LayerW {
                in_norm: r.f32s(H)?,
                q_norm: r.f32s(HD)?,
                k_norm: r.f32s(HD)?,
                canon: r.f32s(C * CANON_K)?,
                w_gate: r.qmat(NH, H)?,
                qkv: r.qmat(C, H)?,
                o: r.qmat(H, H)?,
                value_mix: r.f32s(2)?,
                post_norm: r.f32s(H)?,
                gate_up: r.qmat(2 * I, H)?,
                down: r.qmat(H, I)?,
            });
        }
        if r.off != len {
            return Err(5);
        }
        Ok(Weights {
            embed,
            ngram_table,
            ngram_proj,
            bigram_keys,
            bigram_rows,
            trigram_keys,
            trigram_rows,
            norm,
            layers,
        })
    }
}

// ---------------------------------------------------------------------------
// Engine state
// ---------------------------------------------------------------------------

const MAX_CHECKPOINTS: usize = 32;

#[derive(Clone)]
struct EngineSnapshot {
    seq_pos: usize,
    seg_start: usize,
    prev_token: u32,
    prev2_token: u32,
    hist: Vec<f32>,
}

struct Engine {
    w: Weights,
    max_seq: usize,
    // BF16 KV cache: [layer][0=k/1=v][head][pos][HD]
    kv: Vec<u16>,
    checkpoints: Vec<Option<EngineSnapshot>>,
    // Last two raw QKV vectors per layer for the 3-tap Canon convolution:
    // [layer][0=older,1=newer][C]
    hist: Vec<f32>,
    // cos/sin tables per position: [max_seq][16]
    rope_cos: Vec<f32>,
    rope_sin: Vec<f32>,
    seq_pos: usize,
    seg_start: usize,
    prev_token: u32,
    prev2_token: u32,
    // Scratch buffers
    h: Vec<f32>,
    xn: Vec<f32>,
    qkv_raw: Vec<f32>,
    qkv_eff: Vec<f32>,
    q: Vec<f32>,
    k: Vec<f32>,
    v: Vec<f32>,
    v_first: Vec<f32>,
    o: Vec<f32>,
    mlp_gu: Vec<f32>,
    mlp_act: Vec<f32>,
    ngram_vec: Vec<f32>,
    ngram_out: Vec<f32>,
    scores: Vec<f32>,
    logits: Vec<f32>,
}

impl Engine {
    fn new(w: Weights, max_seq: usize) -> Engine {
        let max_seq = max_seq.clamp(64, 4096);
        let mut rope_cos = vec![0.0f32; max_seq * 16];
        let mut rope_sin = vec![0.0f32; max_seq * 16];
        for p in 0..max_seq {
            for j in 0..16 {
                let freq = 1.0f32 / ROPE_THETA.powf((2 * j) as f32 / RD as f32);
                let a = p as f32 * freq;
                rope_cos[p * 16 + j] = a.cos();
                rope_sin[p * 16 + j] = a.sin();
            }
        }
        Engine {
            w,
            max_seq,
            kv: vec![0u16; L * 2 * NH * max_seq * HD],
            checkpoints: vec![None; MAX_CHECKPOINTS],
            hist: vec![0.0f32; L * 2 * C],
            rope_cos,
            rope_sin,
            seq_pos: 0,
            seg_start: 0,
            prev_token: EOS,
            prev2_token: EOS,
            h: vec![0.0; H],
            xn: vec![0.0; H],
            qkv_raw: vec![0.0; C],
            qkv_eff: vec![0.0; C],
            q: vec![0.0; NH * HD],
            k: vec![0.0; NH * HD],
            v: vec![0.0; NH * HD],
            v_first: vec![0.0; NH * HD],
            o: vec![0.0; NH * HD],
            mlp_gu: vec![0.0; 2 * I],
            mlp_act: vec![0.0; I],
            ngram_vec: vec![0.0; NGRAM_RANK],
            ngram_out: vec![0.0; H],
            scores: vec![0.0; max_seq],
            logits: vec![0.0; V],
        }
    }

    fn reset(&mut self) {
        self.seq_pos = 0;
        self.seg_start = 0;
        self.prev_token = EOS;
        self.prev2_token = EOS;
        self.hist.fill(0.0);
        for slot in self.checkpoints.iter_mut() {
            *slot = None;
        }
    }

    fn save_checkpoint(&mut self, slot: usize) {
        if slot >= MAX_CHECKPOINTS {
            return;
        }
        self.checkpoints[slot] = Some(EngineSnapshot {
            seq_pos: self.seq_pos,
            seg_start: self.seg_start,
            prev_token: self.prev_token,
            prev2_token: self.prev2_token,
            hist: self.hist.clone(),
        });
    }

    fn restore_checkpoint(&mut self, slot: usize) -> bool {
        let Some(snapshot) = self.checkpoints.get(slot).and_then(|entry| entry.clone()) else {
            return false;
        };
        self.seq_pos = snapshot.seq_pos;
        self.seg_start = snapshot.seg_start;
        self.prev_token = snapshot.prev_token;
        self.prev2_token = snapshot.prev2_token;
        self.hist.copy_from_slice(&snapshot.hist);
        // Any later checkpoint belongs to a longer old prefix; invalidate it.
        for entry in self.checkpoints.iter_mut().skip(slot + 1) {
            *entry = None;
        }
        true
    }

    fn lookup(&self, keys: *const i64, rows: *const i32, n: usize, q: i64) -> i32 {
        unsafe {
            let slice = std::slice::from_raw_parts(keys, n);
            let mut lo = 0usize;
            let mut hi = n;
            while lo < hi {
                let mid = (lo + hi) / 2;
                if slice[mid] < q {
                    lo = mid + 1;
                } else {
                    hi = mid;
                }
            }
            let i = if lo >= n { n - 1 } else { lo };
            if slice[i] == q {
                *rows.add(i)
            } else {
                0
            }
        }
    }

    fn ngram_row(&self, token: u32, boundary: bool, prev_boundary: bool) -> usize {
        let p = self.seq_pos;
        let m1 = p >= 1 && !boundary;
        let m2 = p >= 2 && !boundary && !prev_boundary;
        let bi = if m1 {
            let q = self.prev_token as i64 * V as i64 + token as i64;
            self.lookup(self.w.bigram_keys, self.w.bigram_rows, BIGRAM_N, q)
        } else {
            0
        };
        let tri = if m2 {
            let q = ((self.prev2_token as i64 * V as i64) + self.prev_token as i64) * V as i64
                + token as i64;
            self.lookup(self.w.trigram_keys, self.w.trigram_rows, TRIGRAM_N, q)
        } else {
            0
        };
        if tri != 0 { tri as usize } else { bi as usize }
    }

    /// Process one token. Returns false if the context is full.
    fn forward(&mut self, token: u32) -> bool {
        if token as usize >= V || self.seq_pos >= self.max_seq {
            return false;
        }
        let p = self.seq_pos;
        let boundary = p == 0 || self.prev_token == EOS;
        let prev_boundary = p >= 1 && (p == 1 || self.prev2_token == EOS);
        if boundary {
            self.seg_start = p;
        }
        let pos_in_seg = p - self.seg_start;
        let m1 = if p >= 1 && !boundary { 1.0f32 } else { 0.0 };
        let m2 = if p >= 2 && !boundary && !prev_boundary { 1.0f32 } else { 0.0 };
        let ng_row = self.ngram_row(token, boundary, prev_boundary);
        let seg_start = self.seg_start;
        let max_seq = self.max_seq;

        unsafe {
            // 1. Embedding lookup (dequantized int8 row).
            let er = token as usize;
            let escale = *self.w.embed.scales.add(er);
            let edata = self.w.embed.data.add(er * H);
            for j in 0..H {
                self.h[j] = *edata.add(j) as f32 * escale;
            }
            let cos = self.rope_cos.as_ptr().add(pos_in_seg * 16);
            let sin = self.rope_sin.as_ptr().add(pos_in_seg * 16);

            // 2. Layers
            for li in 0..L {
                let lw = &self.w.layers[li];
                if li == NGRAM_INSERT {
                    let tscale = *self.w.ngram_table.scales.add(ng_row);
                    let tdata = self.w.ngram_table.data.add(ng_row * NGRAM_RANK);
                    for j in 0..NGRAM_RANK {
                        self.ngram_vec[j] = *tdata.add(j) as f32 * tscale;
                    }
                    matmul_q8(&self.ngram_vec, &self.w.ngram_proj, &mut self.ngram_out);
                    for j in 0..H {
                        self.h[j] += self.ngram_out[j];
                    }
                }

                rmsnorm(&self.h, lw.in_norm, &mut self.xn, H);
                matmul_q8(&self.xn, &lw.qkv, &mut self.qkv_raw);

                // 3-tap causal Canon convolution on raw QKV.
                let ho = self.hist.as_mut_ptr().add(li * 2 * C);
                let hn = ho.add(C);
                for c in 0..C {
                    let raw = self.qkv_raw[c];
                    let cw = lw.canon.add(c * CANON_K);
                    let s1 = *hn.add(c) * m1;
                    let s2 = *ho.add(c) * m2;
                    self.qkv_eff[c] = raw * (1.0 + *cw) + s1 * *cw.add(1) + s2 * *cw.add(2);
                }
                ptr::copy_nonoverlapping(hn, ho, C);
                ptr::copy_nonoverlapping(self.qkv_raw.as_ptr(), hn, C);

                let qd = NH * HD;
                self.q.copy_from_slice(&self.qkv_eff[0..qd]);
                self.k.copy_from_slice(&self.qkv_eff[qd..2 * qd]);
                self.v.copy_from_slice(&self.qkv_eff[2 * qd..3 * qd]);

                // QK-norm per head, then partial RoPE on first 32 dims.
                qk_rmsnorm_inplace(&mut self.q, lw.q_norm);
                qk_rmsnorm_inplace(&mut self.k, lw.k_norm);
                for head in 0..NH {
                    let base = head * HD;
                    for j in 0..16 {
                        let c = *cos.add(j);
                        let s = *sin.add(j);
                        let a = self.q[base + j];
                        let b = self.q[base + j + 16];
                        self.q[base + j] = a * c - b * s;
                        self.q[base + j + 16] = a * s + b * c;
                        let a = self.k[base + j];
                        let b = self.k[base + j + 16];
                        self.k[base + j] = a * c - b * s;
                        self.k[base + j + 16] = a * s + b * c;
                    }
                }

                // Value residual: layer 0 saves v; later layers mix with it.
                if li == 0 {
                    self.v_first.copy_from_slice(&self.v);
                } else {
                    let mix0 = *lw.value_mix;
                    let mix1 = *lw.value_mix.add(1);
                    for j in 0..qd {
                        self.v[j] = mix0 * self.v[j] + mix1 * self.v_first[j];
                    }
                }

                // Store K/V at slot p in BF16.
                let kv_base = self.kv.as_mut_ptr();
                for head in 0..NH {
                    let src = head * HD;
                    let kd = kv_base.add((((li * 2) * NH + head) * max_seq + p) * HD);
                    let vd = kv_base.add((((li * 2 + 1) * NH + head) * max_seq + p) * HD);
                    for d in 0..HD {
                        *kd.add(d) = f32_to_bf16(self.k[src + d]);
                        *vd.add(d) = f32_to_bf16(self.v[src + d]);
                    }
                }

                // Attention: q[p] against keys in current segment [seg_start..=p].
                let attn_scale = 1.0f32 / (HD as f32).sqrt();
                let n_keys = p - seg_start + 1;
                for head in 0..NH {
                    let qh = self.q.as_ptr().add(head * HD);
                    let kbase = kv_base.add((((li * 2) * NH + head) * max_seq + seg_start) * HD);
                    let vbase =
                        kv_base.add((((li * 2 + 1) * NH + head) * max_seq + seg_start) * HD);
                    let mut max_score = f32::NEG_INFINITY;
                    for j in 0..n_keys {
                        let score = dot_bf16_f32(kbase.add(j * HD), qh, HD) * attn_scale;
                        self.scores[j] = score;
                        if score > max_score {
                            max_score = score;
                        }
                    }
                    let mut sum = 0.0f32;
                    for j in 0..n_keys {
                        let e = (self.scores[j] - max_score).exp();
                        self.scores[j] = e;
                        sum += e;
                    }
                    let inv_sum = 1.0f32 / sum;
                    let out = self.o.as_mut_ptr().add(head * HD);
                    for d in 0..HD {
                        *out.add(d) = 0.0;
                    }
                    for j in 0..n_keys {
                        axpy_bf16(out, vbase.add(j * HD), self.scores[j] * inv_sum, HD);
                    }
                }

                // Per-head sigmoid gate (computed from normed input xn).
                let mut gate = [0.0f32; NH];
                for g in 0..NH {
                    let z = dot_q8_f32(self.xn.as_ptr(), lw.w_gate.data.add(g * H), H)
                        * *lw.w_gate.scales.add(g);
                    gate[g] = 1.0f32 / (1.0f32 + (-z).exp());
                }
                for head in 0..NH {
                    let g = gate[head];
                    for d in 0..HD {
                        self.o[head * HD + d] *= g;
                    }
                }

                // Output projection + residual.
                matmul_q8(&self.o, &lw.o, &mut self.xn);
                for j in 0..H {
                    self.h[j] += self.xn[j];
                }

                // SwiGLU MLP + residual.
                rmsnorm(&self.h, lw.post_norm, &mut self.xn, H);
                matmul_q8(&self.xn, &lw.gate_up, &mut self.mlp_gu);
                for j in 0..I {
                    let g = self.mlp_gu[j];
                    let u = self.mlp_gu[I + j];
                    self.mlp_act[j] = (g / (1.0 + (-g).exp())) * u;
                }
                matmul_q8(&self.mlp_act, &lw.down, &mut self.xn);
                for j in 0..H {
                    self.h[j] += self.xn[j];
                }
            }

            // 3. Final norm + tied lm_head logits.
            rmsnorm(&self.h, self.w.norm, &mut self.xn, H);
            matmul_q8(&self.xn, &self.w.embed, &mut self.logits);
        }

        self.seq_pos = p + 1;
        self.prev2_token = self.prev_token;
        self.prev_token = token;
        true
    }
}

/// y[0..rows] = scales[r] * dot(x[0..cols], q[r])
#[inline]
unsafe fn matmul_q8(x: &[f32], m: &QMat, y: &mut [f32]) {
    unsafe {
        for r in 0..m.rows {
            let d = dot_q8_f32(x.as_ptr(), m.data.add(r * m.cols), m.cols);
            *y.get_unchecked_mut(r) = d * *m.scales.add(r);
        }
    }
}

/// out[0..n] = x[0..n] * rsqrt(mean(x^2) + eps) * weight[0..n]
#[inline]
fn rmsnorm(x: &[f32], weight: *const f32, out: &mut [f32], n: usize) {
    let mut ss = 0.0f32;
    for &v in &x[..n] {
        ss += v * v;
    }
    let inv = 1.0f32 / (ss / n as f32 + EPS).sqrt();
    unsafe {
        for i in 0..n {
            out[i] = x[i] * inv * *weight.add(i);
        }
    }
}

/// In-place per-head RMSNorm for q or k (each head has HD=64 dims, shared weight).
#[inline]
fn qk_rmsnorm_inplace(v: &mut [f32], weight: *const f32) {
    for h in 0..NH {
        let s = &mut v[h * HD..(h + 1) * HD];
        let mut ss = 0.0f32;
        for &x in s.iter() {
            ss += x * x;
        }
        let inv = 1.0f32 / (ss / HD as f32 + EPS).sqrt();
        unsafe {
            for d in 0..HD {
                s[d] = s[d] * inv * *weight.add(d);
            }
        }
    }
}

// ---------------------------------------------------------------------------
// Exported WASM ABI
// ---------------------------------------------------------------------------

const MAX_SESSIONS: usize = 4;

static mut SESSIONS: [*mut Engine; MAX_SESSIONS] = [ptr::null_mut(); MAX_SESSIONS];
static mut SESSION_COUNT: usize = 0;
static mut BASE_WEIGHTS: *mut Weights = ptr::null_mut();
static mut BASE_PTR: *const u8 = ptr::null();
static mut BASE_LEN: usize = 0;

fn clear_sessions() {
    unsafe {
        for i in 0..MAX_SESSIONS {
            if !SESSIONS[i].is_null() {
                drop(Box::from_raw(SESSIONS[i]));
                SESSIONS[i] = ptr::null_mut();
            }
        }
        SESSION_COUNT = 0;
    }
}

fn clear_base() {
    unsafe {
        if !BASE_WEIGHTS.is_null() {
            drop(Box::from_raw(BASE_WEIGHTS));
            BASE_WEIGHTS = ptr::null_mut();
        }
        BASE_PTR = ptr::null();
        BASE_LEN = 0;
    }
}

fn ensure_base(weights_ptr: *const u8, weights_len: usize) -> i32 {
    unsafe {
        if !BASE_WEIGHTS.is_null() && BASE_PTR == weights_ptr && BASE_LEN == weights_len {
            return 0;
        }
        clear_sessions();
        clear_base();
        match Weights::parse(weights_ptr, weights_len) {
            Ok(w) => {
                BASE_WEIGHTS = Box::into_raw(Box::new(w));
                BASE_PTR = weights_ptr;
                BASE_LEN = weights_len;
                0
            }
            Err(e) => -e,
        }
    }
}

fn session_new(max_seq: usize) -> i32 {
    unsafe {
        if BASE_WEIGHTS.is_null() {
            return -1;
        }
        if SESSION_COUNT >= MAX_SESSIONS {
            return -4;
        }
        let w = (*BASE_WEIGHTS).clone_shared();
        SESSIONS[SESSION_COUNT] = Box::into_raw(Box::new(Engine::new(w, max_seq)));
        let id = SESSION_COUNT as i32;
        SESSION_COUNT += 1;
        id
    }
}

fn session(id: i32) -> Option<&'static mut Engine> {
    unsafe {
        if id < 0 || id as usize >= SESSION_COUNT || SESSIONS[id as usize].is_null() {
            None
        } else {
            Some(&mut *SESSIONS[id as usize])
        }
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_alloc(size: usize) -> *mut u8 {
    let size = size.max(1);
    unsafe { alloc(Layout::from_size_align_unchecked(size, 64)) }
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_init(weights_ptr: *const u8, weights_len: usize, max_seq: usize) -> i32 {
    let rc = ensure_base(weights_ptr, weights_len);
    if rc != 0 {
        return rc;
    }
    clear_sessions();
    let id = session_new(max_seq);
    if id < 0 { -id } else { 0 }
}

/// Create an additional session sharing the already-parsed weight pointers.
#[unsafe(no_mangle)]
pub extern "C" fn haidass_session_new(weights_ptr: *const u8, weights_len: usize, max_seq: usize) -> i32 {
    let rc = ensure_base(weights_ptr, weights_len);
    if rc != 0 {
        return rc;
    }
    session_new(max_seq)
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_session_reset(session_id: i32) {
    if let Some(eng) = session(session_id) {
        eng.reset();
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_session_forward(session_id: i32, token: u32) -> i32 {
    let Some(eng) = session(session_id) else { return -1 };
    if eng.forward(token) {
        eng.seq_pos as i32
    } else {
        -2
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_session_logits_ptr(session_id: i32) -> *const f32 {
    match session(session_id) {
        Some(eng) => eng.logits.as_ptr(),
        None => ptr::null(),
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_session_checkpoint_save(session_id: i32, slot: i32) -> i32 {
    if slot < 0 || slot as usize >= MAX_CHECKPOINTS {
        return -1;
    }
    match session(session_id) {
        Some(eng) => {
            eng.save_checkpoint(slot as usize);
            0
        }
        None => -1,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_session_checkpoint_restore(session_id: i32, slot: i32) -> i32 {
    if slot < 0 || slot as usize >= MAX_CHECKPOINTS {
        return -1;
    }
    match session(session_id) {
        Some(eng) => i32::from(eng.restore_checkpoint(slot as usize)),
        None => -1,
    }
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_reset() {
    haidass_session_reset(0);
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_forward(token: u32) -> i32 {
    haidass_session_forward(0, token)
}

#[unsafe(no_mangle)]
pub extern "C" fn haidass_logits_ptr() -> *const f32 {
    haidass_session_logits_ptr(0)
}
