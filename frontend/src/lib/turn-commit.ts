export interface TurnCommitRecord {
  turnId: string
  apply: () => void | Promise<void>
}

const committed = new Set<string>()
let queue: Promise<void> = Promise.resolve()

/** Single commit path: idempotent per turn id and serialized across concurrent turns. */
export async function commitTurn(turnId: string, apply: () => void | Promise<void>): Promise<'committed' | 'duplicate'> {
  if (!turnId || committed.has(turnId)) return 'duplicate'
  committed.add(turnId)
  if (committed.size > 200) {
    const first = committed.values().next().value
    if (first) committed.delete(first)
  }
  let result: 'committed' | 'duplicate' = 'committed'
  queue = queue.then(async () => {
    try {
      await apply()
    } catch (err) {
      committed.delete(turnId)
      result = 'duplicate'
      throw err
    }
  })
  await queue
  return result
}

export function resetTurnCommits(): void {
  committed.clear()
  queue = Promise.resolve()
}
