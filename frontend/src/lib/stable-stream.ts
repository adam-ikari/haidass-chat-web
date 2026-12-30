const STRONG_BOUNDARY = '。！？!?\n；;'
const SOFT_BOUNDARY = '，,'

function stableCut(text: string): number {
  let cut = 0
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (STRONG_BOUNDARY.includes(ch)) {
      cut = i + 1
      continue
    }
    if (ch === '.') {
      const next = text[i + 1]
      if (next === undefined || /\s/.test(next)) cut = i + 1
      continue
    }
    if (SOFT_BOUNDARY.includes(ch) && i + 1 >= 12) cut = i + 1
  }
  return cut
}

/**
 * Visible output is append-only: only stable clauses are exposed, while the
 * unfinished draft stays hidden until a boundary is reached.
 */
export class StableTextStream {
  private committed = ''
  private draft = ''

  push(fullText: string): string {
    if (!fullText) return this.committed
    if (!fullText.startsWith(this.committed)) {
      // Rewrites during sanitization never shrink already visible output.
      this.draft = ''
      return this.committed
    }
    const pending = fullText.slice(this.committed.length)
    const cut = stableCut(pending)
    if (cut > 0) {
      this.committed += pending.slice(0, cut)
      this.draft = pending.slice(cut)
    } else {
      this.draft = pending
    }
    return this.committed
  }

  reset(): void {
    this.committed = ''
    this.draft = ''
  }

  visible(): string {
    return this.committed
  }

  pending(): string {
    return this.draft
  }
}
