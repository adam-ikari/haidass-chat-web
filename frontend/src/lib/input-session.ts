export class InputSession {
  committedPrefix = ''
  draft = ''
  revision = 0

  updateDraft(text: string): number {
    this.draft = text
    this.revision += 1
    return this.revision
  }

  commit(): string {
    const text = this.draft
    this.committedPrefix = text
    this.draft = ''
    this.revision += 1
    return text
  }

  clear(): void {
    this.committedPrefix = ''
    this.draft = ''
    this.revision += 1
  }
}

export class BackpressureQueue<T> {
  private items: T[] = []
  private readonly maxBuffered: number
  dropped = 0

  constructor(maxBuffered: number) {
    this.maxBuffered = maxBuffered
  }

  push(item: T): void {
    if (this.items.length >= this.maxBuffered) {
      this.items.shift()
      this.dropped += 1
    }
    this.items.push(item)
  }

  shift(): T | undefined {
    return this.items.shift()
  }

  get size(): number {
    return this.items.length
  }
}

export const inputSession = new InputSession()
export const ttsQueue = new BackpressureQueue<{ text: string; at: number }>(3)
export const proactiveQueue = new BackpressureQueue<{ text: string; at: number }>(2)
