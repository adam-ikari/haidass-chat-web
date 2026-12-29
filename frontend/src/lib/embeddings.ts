import { Embeddings } from '@langchain/core/embeddings'
import { ARCH } from './engine/weights'
import type { TokenEmbedder } from './embedder'
import type { HaidassTokenizer } from './tokenizer'

/** 512-d dense embeddings from the loaded model's own token embedding table. */
export class HaidassEmbeddings extends Embeddings {
  readonly dim: number
  private readonly tokenizer: HaidassTokenizer
  private readonly embedder: TokenEmbedder

  constructor(tokenizer: HaidassTokenizer, embedder: TokenEmbedder) {
    super({})
    this.tokenizer = tokenizer
    this.embedder = embedder
    this.dim = embedder.dim
  }

  private embedOne(text: string): number[] {
    const ids = this.tokenizer
      .encode(text)
      .filter((id) => id < ARCH.V && !this.tokenizer.specialIds.has(id))
    return Array.from(this.embedder.embedTokens(ids))
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.embedOne(text))
  }

  async embedQuery(text: string): Promise<number[]> {
    return this.embedOne(text)
  }
}
