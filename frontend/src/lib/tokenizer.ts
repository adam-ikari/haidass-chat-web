// Haidass-Chat-2.0-146M tokenizer: byte-level BPE with the GPT-2 style
// pre-tokenizer from tokenizer.json. No dependencies; mirrors the HF tokenizer.

const PRETOKEN_RE =
  /(?:'[sS]|'[tT]|'[rR][eE]|'[vV][eE]|'[mM]|'[lL][lL]|'[dD])|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}| ?[^\s\p{L}\p{N}]+[\r\n]*|\s*[\r\n]+|\s+(?!\S)|\s+/gu;

function bytesToUnicode() {
  const bs: number[] = [];
  for (let i = 33; i <= 126; i++) bs.push(i);
  for (let i = 161; i <= 172; i++) bs.push(i);
  for (let i = 174; i <= 255; i++) bs.push(i);
  const cs = bs.slice();
  let n = 0;
  for (let b = 0; b < 256; b++) {
    if (!bs.includes(b)) {
      bs.push(b);
      cs.push(256 + n++);
    }
  }
  const enc: string[] = new Array(256);
  const dec = new Map<string, number>();
  for (let i = 0; i < bs.length; i++) {
    const ch = String.fromCodePoint(cs[i]);
    enc[bs[i]] = ch;
    dec.set(ch, bs[i]);
  }
  return { enc, dec };
}

const { enc: BYTE_ENC, dec: BYTE_DEC } = bytesToUnicode();
const txtEnc = new TextEncoder();
const txtDec = new TextDecoder('utf-8');

export interface TokenizerFile {
  model: {
    vocab: Record<string, number>;
    merges: [string, string][];
  };
  added_tokens?: { id: number; content: string; special?: boolean }[];
}

export class HaidassTokenizer {
  vocab: Record<string, number>;
  idToToken: string[];
  merges: Map<string, number>;
  specialIds = new Set<number>();
  specialRe: RegExp;
  cache = new Map<string, number[]>();

  constructor(json: TokenizerFile) {
    this.vocab = json.model.vocab;
    this.idToToken = [];
    for (const [tok, id] of Object.entries(this.vocab)) this.idToToken[id] = tok;
    this.merges = new Map();
    json.model.merges.forEach(([a, b], rank) => this.merges.set(`${a}\u0000${b}`, rank));
    const specials: string[] = [];
    for (const t of json.added_tokens || []) {
      if (t.special) {
        this.specialIds.add(t.id);
        specials.push(t.content);
      }
    }
    specials.sort((a, b) => b.length - a.length);
    const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    this.specialRe = new RegExp(specials.map(escape).join('|'), 'g');
  }

  static async load(url: string): Promise<HaidassTokenizer> {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`tokenizer.json: HTTP ${res.status}`);
    return new HaidassTokenizer((await res.json()) as TokenizerFile);
  }

  _byteLevelEncode(piece: string): string {
    const bytes = txtEnc.encode(piece);
    let s = '';
    for (const b of bytes) s += BYTE_ENC[b];
    return s;
  }

  _bpe(piece: string): number[] {
    const token = this._byteLevelEncode(piece);
    let ids = this.cache.get(token);
    if (ids) return ids;
    let symbols = Array.from(token);
    while (symbols.length > 1) {
      let bestRank = Infinity;
      let bestIdx = -1;
      for (let i = 0; i < symbols.length - 1; i++) {
        const r = this.merges.get(`${symbols[i]}\u0000${symbols[i + 1]}`);
        if (r !== undefined && r < bestRank) {
          bestRank = r;
          bestIdx = i;
        }
      }
      if (bestIdx < 0) break;
      const a = symbols[bestIdx];
      const b = symbols[bestIdx + 1];
      const next: string[] = [];
      for (let i = 0; i < symbols.length; ) {
        if (i < symbols.length - 1 && symbols[i] === a && symbols[i + 1] === b) {
          next.push(a + b);
          i += 2;
        } else {
          next.push(symbols[i++]);
        }
      }
      symbols = next;
    }
    ids = symbols.map((s) => this.vocab[s] ?? 0);
    if (this.cache.size < 4096) this.cache.set(token, ids);
    return ids;
  }

  _encodePlain(text: string, out: number[]): void {
    if (!text) return;
    const pieces = text.match(PRETOKEN_RE);
    if (!pieces) return;
    for (const piece of pieces) {
      for (const id of this._bpe(piece)) out.push(id);
    }
  }

  encode(text: string): number[] {
    const out: number[] = [];
    let last = 0;
    this.specialRe.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = this.specialRe.exec(text)) !== null) {
      if (m.index > last) this._encodePlain(text.slice(last, m.index), out);
      out.push(this.vocab[m[0]]);
      last = m.index + m[0].length;
    }
    if (last < text.length) this._encodePlain(text.slice(last), out);
    return out;
  }

  decode(ids: number[], skipSpecial = true): string {
    const bytes: number[] = [];
    for (const id of ids) {
      const tok = this.idToToken[id];
      if (tok === undefined) continue;
      if (this.specialIds.has(id)) {
        if (!skipSpecial) for (const b of txtEnc.encode(tok)) bytes.push(b);
        continue;
      }
      for (const ch of tok) {
        const b = BYTE_DEC.get(ch);
        if (b !== undefined) bytes.push(b);
      }
    }
    return txtDec.decode(new Uint8Array(bytes));
  }
}
