import { HaidassTokenizer } from './tokenizer.js';

const V = 36864;
const IM_START = 36800;
const IM_END = 36801;
const STOP = new Set([0, IM_END]);
const MODEL_KEY = (() => {
  const q = new URLSearchParams(location.search).get('model');
  return q === 'en' || q === 'zh' ? q : null;
})();
const MODEL_BASE = MODEL_KEY === 'zh' ? 'model-zh/' : 'model/';
const MODEL_META = {
  zh: { name: 'Haidass-Chat-2.0-146M-zh', label: '中文模型', desc: '中文日常对话' },
  en: { name: 'Haidass-Chat-2.0-146M', label: '英文模型', desc: '英文日常对话' },
};

const els = {
  loadState: document.getElementById('loadState'),
  loadText: document.getElementById('loadText'),
  loadBar: document.getElementById('loadBar'),
  progress: document.querySelector('.progress'),
  chat: document.getElementById('chat'),
  form: document.getElementById('composer'),
  input: document.getElementById('input'),
  send: document.getElementById('send'),
  stop: document.getElementById('stop'),
  status: document.getElementById('status'),
  linkEn: document.getElementById('linkEn'),
  linkZh: document.getElementById('linkZh'),
};

let wasm = null;
let mem = null;
let tokenizer = null;
let manifest = null;
let ready = false;
let busy = false;
let stopRequested = false;
const messages = [];

const tick = () => new Promise((r) => setTimeout(r, 0));

function setLoad(text, pct) {
  els.loadText.textContent = text;
  els.loadBar.style.width = `${Math.max(0, Math.min(100, pct)).toFixed(1)}%`;
  els.progress.setAttribute('aria-valuenow', String(Math.round(pct)));
}

function num(id, def, min, max) {
  const v = parseFloat(document.getElementById(id).value);
  if (!Number.isFinite(v)) return def;
  return Math.min(max, Math.max(min, v));
}

function addMessage(role, text) {
  const wrap = document.createElement('article');
  wrap.className = `msg ${role}`;
  const label = document.createElement('div');
  label.className = 'msg-role';
  label.textContent = role === 'user' ? '你' : 'Haidass';
  const body = document.createElement('div');
  body.className = 'msg-text';
  body.textContent = text;
  wrap.append(label, body);
  els.chat.append(wrap);
  els.chat.scrollTop = els.chat.scrollHeight;
  return body;
}

function showWelcome() {
  const wrap = document.createElement('div');
  wrap.className = 'welcome';
  const h2 = document.createElement('h2');
  h2.textContent = '在浏览器里直接对话';
  const p = document.createElement('p');
  p.textContent = manifest.language === 'zh'
    ? '模型权重已在本地加载，对话不会发送到任何服务器。试试下面的中文示例：'
    : '模型权重已在本地加载，对话不会发送到任何服务器。模型以英文对话为主，试试下面的英文示例：';
  const box = document.createElement('div');
  box.className = 'examples';
  for (const prompt of manifest.examples || []) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'example';
    b.textContent = prompt;
    b.addEventListener('click', () => send(prompt));
    box.append(b);
  }
  wrap.append(h2, p, box);
  els.chat.append(wrap);
  return wrap;
}

function isConfirmed(key) {
  try {
    return localStorage.getItem(`hd-confirm-${key}`) === '1';
  } catch {
    return false;
  }
}

function confirmModel(key) {
  try {
    localStorage.setItem(`hd-confirm-${key}`, '1');
  } catch {
    // 隐私模式下无法记住确认，仍允许本次下载
  }
  location.href = `?model=${key}`;
}

function renderGate() {
  els.loadState.hidden = true;
  els.input.disabled = true;
  els.send.disabled = true;
  els.input.placeholder = '请先确认下载模型';
  els.status.textContent = '按需下载：确认后才会下载所选模型（约 151 MB）';
  if (MODEL_KEY) {
    const link = MODEL_KEY === 'zh' ? els.linkZh : els.linkEn;
    link.setAttribute('aria-current', 'page');
  }
  const wrap = document.createElement('div');
  wrap.className = 'welcome gate';
  const h2 = document.createElement('h2');
  const p = document.createElement('p');
  if (MODEL_KEY) {
    h2.textContent = `下载并加载${MODEL_META[MODEL_KEY].label}？`;
    p.textContent = '模型约 151 MB，体积较大，确认后才会开始下载；只会下载这个模型，不会同时下载另一个。';
  } else {
    h2.textContent = '选择并确认要下载的模型';
    p.textContent = '两个模型各约 151 MB。下载前需要你确认；只会下载所选模型，不会同时下载两个。';
  }
  const cards = document.createElement('div');
  cards.className = 'model-cards';
  for (const key of ['zh', 'en']) {
    const meta = MODEL_META[key];
    const card = document.createElement('div');
    card.className = `model-card${key === MODEL_KEY ? ' selected' : ''}`;
    const title = document.createElement('strong');
    title.textContent = meta.name;
    const desc = document.createElement('span');
    desc.textContent = `${meta.desc} · 约 151 MB`;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = key === MODEL_KEY ? 'btn primary' : 'btn';
    btn.textContent = key === MODEL_KEY
      ? `确认下载${meta.label}（约 151 MB）`
      : `下载${meta.label}（约 151 MB）`;
    btn.addEventListener('click', () => confirmModel(key));
    card.append(title, desc, btn);
    cards.append(card);
  }
  wrap.append(h2, p, cards);
  els.chat.append(wrap);
}

function applyManifest() {
  document.title = `${manifest.name} · 浏览器本地运行 (WebAssembly)`;
  document.querySelector('.title h1').textContent = manifest.name;
  document.querySelector('.sub').textContent =
    `${manifest.description} · WebAssembly SIMD 本地推理 · 无需服务器`;
  els.input.placeholder = manifest.placeholder || '输入消息，Enter 发送，Shift+Enter 换行';
  const d = manifest.defaults || {};
  document.getElementById('temp').value = d.temperature ?? 0.6;
  document.getElementById('topP').value = d.topP ?? 0.9;
  document.getElementById('maxNew').value = d.maxNew ?? 256;
  document.getElementById('repPenalty').value = d.repPenalty ?? 1.05;
  for (const [key, link] of [['en', els.linkEn], ['zh', els.linkZh]]) {
    if (key === MODEL_KEY) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
}

function buildPrompt(history) {
  let s = '';
  for (const m of history) s += `<|im_start|>${m.role}\n${m.content}<|im_end|>\n`;
  s += '<|im_start|>assistant\n';
  return tokenizer.encode(s);
}

function sampleNext(genIds) {
  const logits = new Float32Array(new Float32Array(mem.buffer, wasm.haidass_logits_ptr(), V));
  logits[IM_START] = -Infinity;
  for (let i = 36802; i < V; i++) logits[i] = -Infinity;

  const rep = num('repPenalty', 1.05, 1, 2);
  if (rep > 1 && genIds.length) {
    for (const t of new Set(genIds.slice(-64))) {
      const v = logits[t];
      logits[t] = v > 0 ? v / rep : v * rep;
    }
  }

  const temp = num('temp', 0.6, 0, 2);
  if (temp <= 1e-4) {
    let best = 0;
    let bv = -Infinity;
    for (let i = 0; i < V; i++) {
      if (logits[i] > bv) {
        bv = logits[i];
        best = i;
      }
    }
    return best;
  }

  let max = -Infinity;
  for (let i = 0; i < V; i++) {
    logits[i] /= temp;
    if (logits[i] > max) max = logits[i];
  }
  let sum = 0;
  for (let i = 0; i < V; i++) {
    const p = Math.exp(logits[i] - max);
    logits[i] = p;
    sum += p;
  }

  const topP = num('topP', 0.9, 0.05, 1);
  if (topP < 1) {
    const sorted = new Float32Array(logits).sort();
    const limit = topP * sum;
    let cum = 0;
    let cutoff = Infinity;
    for (let i = sorted.length - 1; i >= 0; i--) {
      const p = sorted[i];
      if (p <= 0) break;
      if (cum > limit) {
        cutoff = p;
        break;
      }
      cum += p;
    }
    if (cutoff !== Infinity) {
      let kept = 0;
      for (let i = 0; i < V; i++) {
        if (logits[i] <= cutoff) logits[i] = 0;
        else kept += logits[i];
      }
      sum = kept;
    }
  }

  let r = Math.random() * sum;
  for (let i = 0; i < V; i++) {
    const p = logits[i];
    if (p <= 0) continue;
    r -= p;
    if (r <= 0) return i;
  }
  return 0;
}

async function send(text) {
  if (!ready || busy) return;
  text = text.trim();
  if (!text) return;

  busy = true;
  stopRequested = false;
  els.input.value = '';
  els.input.style.height = '';
  els.input.disabled = true;
  els.send.disabled = true;
  els.stop.hidden = false;
  els.stop.disabled = false;
  const welcome = els.chat.querySelector('.welcome');
  if (welcome) welcome.remove();

  messages.push({ role: 'user', content: text });
  addMessage('user', text);
  const body = addMessage('assistant', '');
  body.classList.add('pending');
  const gen = [];
  let reply = '';

  try {
    let hist = messages.slice();
    const maxSeq = manifest.maxSeq || 2048;
    let ids = buildPrompt(hist);
    while (ids.length > maxSeq - 64 && hist.length > 1) {
      hist.splice(0, 2);
      ids = buildPrompt(hist);
    }
    if (ids.length > maxSeq) ids = ids.slice(ids.length - maxSeq);
    const maxNew = Math.min(num('maxNew', 256, 8, 512), Math.max(1, maxSeq - ids.length));

    wasm.haidass_reset();
    const t0 = performance.now();
    let lastYield = t0;
    for (let i = 0; i < ids.length; i++) {
      if (stopRequested) break;
      const rc = wasm.haidass_forward(ids[i]);
      if (rc < 0) throw new Error(`forward 返回错误 ${rc}`);
      if (i < ids.length - 1 && performance.now() - lastYield > 50) {
        els.status.textContent = `处理输入 ${i + 1}/${ids.length} tokens…`;
        await tick();
        lastYield = performance.now();
      }
    }
    const prefillMs = performance.now() - t0;

    if (!stopRequested) {
      const tGen = performance.now();
      for (let step = 0; step < maxNew; step++) {
        if (stopRequested) break;
        const next = sampleNext(gen);
        if (STOP.has(next)) break;
        gen.push(next);
        reply = tokenizer.decode(gen).trimStart();
        body.textContent = reply;
        els.chat.scrollTop = els.chat.scrollHeight;
        if (step + 1 >= maxNew) break;
        const rc = wasm.haidass_forward(next);
        if (rc < 0) break;
        if ((step & 1) === 0) {
          const secs = (performance.now() - tGen) / 1000;
          els.status.textContent = `生成中… ${gen.length} tokens · ${secs > 0 ? (gen.length / secs).toFixed(1) : '0'} tok/s`;
          await tick();
        }
      }
      const genMs = performance.now() - tGen;
      const finalText = tokenizer.decode(gen).trim();
      body.textContent = finalText || '（空回复）';
      if (finalText) messages.push({ role: 'assistant', content: finalText });
      els.status.textContent = stopRequested
        ? `已停止生成 · 已输出 ${gen.length} tokens`
        : `${ids.length} prompt tokens · prefill ${Math.round(prefillMs)} ms · ` +
          `${gen.length} tokens · ${genMs > 0 ? (gen.length / (genMs / 1000)).toFixed(1) : '0'} tok/s`;
    } else {
      const finalText = tokenizer.decode(gen).trim();
      body.textContent = finalText || '（已停止）';
      if (finalText) messages.push({ role: 'assistant', content: finalText });
      els.status.textContent = '已停止生成';
    }
  } catch (err) {
    console.error(err);
    body.textContent = `生成出错：${err.message}`;
    els.status.textContent = '生成失败';
  } finally {
    body.classList.remove('pending');
    busy = false;
    stopRequested = false;
    els.input.disabled = false;
    els.send.disabled = false;
    els.stop.hidden = true;
    els.input.focus();
  }
}

async function boot() {
  try {
    setLoad('加载分词器与引擎…', 0);
    const tokPromise = HaidassTokenizer.load(`${MODEL_BASE}tokenizer.json`);
    const manRes = await fetch(`${MODEL_BASE}manifest.json`);
    if (!manRes.ok) throw new Error(`model/manifest.json HTTP ${manRes.status}`);
    manifest = await manRes.json();
    applyManifest();

    const wasmRes = await fetch('haidass_engine.wasm');
    if (!wasmRes.ok) throw new Error(`haidass_engine.wasm HTTP ${wasmRes.status}`);
    const { instance } = await WebAssembly.instantiate(await wasmRes.arrayBuffer(), {});
    wasm = instance.exports;
    mem = wasm.memory;

    const wlen = manifest.weightsBytes;
    const wptr = wasm.haidass_alloc(wlen);
    if (!wptr) throw new Error('WASM 内存分配失败');

    const res = await fetch(`${MODEL_BASE}weights.bin`);
    if (!res.ok) throw new Error(`model/weights.bin HTTP ${res.status}`);
    if (!res.body) throw new Error('浏览器不支持流式读取');
    const reader = res.body.getReader();
    let got = 0;
    let shown = -1;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (got + value.length > wlen) throw new Error('weights.bin 大小超过 manifest 声明');
      new Uint8Array(mem.buffer, wptr + got, value.length).set(value);
      got += value.length;
      const pct = Math.floor((got / wlen) * 200) / 2;
      if (pct !== shown) {
        shown = pct;
        setLoad(`加载权重 ${(got / 1048576).toFixed(1)} / ${(wlen / 1048576).toFixed(1)} MB`, pct);
        await tick();
      }
    }
    if (got !== wlen) throw new Error(`weights.bin 不完整 (${got}/${wlen})`);

    setLoad('初始化推理引擎…', 100);
    await tick();
    const rc = wasm.haidass_init(wptr, wlen, manifest.maxSeq || 2048);
    if (rc !== 0) throw new Error(`引擎初始化失败 (code ${rc})`);

    tokenizer = await tokPromise;
    ready = true;
    els.loadState.hidden = true;
    els.input.disabled = false;
    els.send.disabled = false;
    els.status.textContent = `${manifest.name} 就绪 · ${manifest.quantization} · 上下文 ${manifest.maxSeq} tokens`;
    showWelcome();
    els.input.focus();
  } catch (err) {
    console.error(err);
    setLoad(`加载失败：${err.message}。请检查网络后刷新重试，或运行 python3 scripts/convert.py 生成模型文件。`, 0);
  }
}

function autosize() {
  els.input.style.height = 'auto';
  els.input.style.height = `${Math.min(els.input.scrollHeight, 160)}px`;
}

els.form.addEventListener('submit', (e) => {
  e.preventDefault();
  send(els.input.value);
});

els.input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    send(els.input.value);
  }
});
els.input.addEventListener('input', autosize);
els.stop.addEventListener('click', () => {
  stopRequested = true;
  els.stop.disabled = true;
});

if (!MODEL_KEY || !isConfirmed(MODEL_KEY)) {
  renderGate();
} else {
  boot();
}
