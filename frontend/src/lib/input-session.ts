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

export const inputSession = new InputSession()
