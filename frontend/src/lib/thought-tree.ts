import { LANG } from './config'
import { COPY } from './i18n'
import type { ThoughtTraceEntry, ThoughtTraceKind } from './thought-trace'

const copy = COPY[LANG]

export type ThoughtNodeKind = ThoughtTraceKind | 'root'

export interface ThoughtNode {
  id: string
  label: string
  kind: ThoughtNodeKind
  text?: string
  meta?: string
  pending?: boolean
  children: ThoughtNode[]
}

export interface ThoughtForestInput {
  messages: { id: string; role: string; content: string }[]
  innerMap: Record<string, string>
  thoughtTraceMap: Record<string, ThoughtTraceEntry[]>
  pendingTrace: ThoughtTraceEntry[]
  pendingInner: string
  innerActive: boolean
  mindTrace: ThoughtTraceEntry[]
  mindActive: boolean
}

const KIND_ORDER: ThoughtTraceKind[] = ['jev', 'thought', 'verify', 'mind']
const KIND_LABEL: Record<ThoughtTraceKind, string> = {
  jev: copy.traceKindJev,
  thought: copy.traceKindThought,
  verify: copy.traceKindVerify,
  mind: copy.traceKindMind,
}

function leaf(entry: ThoughtTraceEntry, pending = false): ThoughtNode {
  return {
    id: entry.id,
    label: entry.label,
    kind: entry.kind,
    text: entry.text,
    meta: entry.meta,
    pending,
    children: [],
  }
}

function groupedBranches(
  prefix: string,
  entries: ThoughtTraceEntry[],
  pendingThought?: ThoughtNode,
): ThoughtNode[] {
  const groups = new Map<ThoughtTraceKind, ThoughtNode[]>()
  const add = (kind: ThoughtTraceKind, node: ThoughtNode) => {
    const list = groups.get(kind)
    if (list) list.push(node)
    else groups.set(kind, [node])
  }
  for (const entry of entries) add(entry.kind, leaf(entry))
  if (pendingThought) add(pendingThought.kind as ThoughtTraceKind, pendingThought)
  return KIND_ORDER.flatMap((kind) => {
    const children = groups.get(kind)
    if (!children?.length) return []
    return [
      {
        id: `${prefix}:branch:${kind}`,
        label: KIND_LABEL[kind],
        kind,
        children,
      },
    ]
  })
}

function messagePreview(content: string): string {
  const text = content.replace(/\s+/g, ' ').trim()
  if (text.length <= 18) return text
  return `${text.slice(0, 18)}…`
}

export function thoughtNodeCount(node: ThoughtNode): number {
  if (!node.children.length) return 1
  return node.children.reduce((sum, child) => sum + thoughtNodeCount(child), 0)
}

/**
 * Build a forest rather than one flat timeline: every reply and background
 * cycle is a root, and each root forks into independent reasoning branches.
 */
export function buildThoughtForest(input: ThoughtForestInput): ThoughtNode[] {
  const roots: ThoughtNode[] = []
  const messageIds = new Set(input.messages.map((message) => message.id))

  for (const message of input.messages) {
    if (message.role !== 'assistant') continue
    const trace = input.thoughtTraceMap[message.id]
    const entries: ThoughtTraceEntry[] = trace?.length
      ? trace
      : input.innerMap[message.id]
        ? [
            {
              id: `inner-${message.id}`,
              kind: 'thought',
              label: copy.traceKindThought,
              text: input.innerMap[message.id],
            },
          ]
        : []
    if (!entries.length) continue
    const preview = messagePreview(message.content)
    roots.push({
      id: `message:${message.id}`,
      label: preview ? `${copy.thoughtRootReply} · ${preview}` : copy.thoughtRootReply,
      kind: 'root',
      children: groupedBranches(`message:${message.id}`, entries),
    })
  }

  const orphanEntries = Object.entries(input.thoughtTraceMap)
    .filter(([id]) => !messageIds.has(id))
    .flatMap(([, entries]) => entries)
  if (orphanEntries.length) {
    roots.push({
      id: 'history:root',
      label: copy.thoughtRootHistory,
      kind: 'root',
      children: groupedBranches('history', orphanEntries),
    })
  }

  const mindChildren: ThoughtNode[] = []
  const cycles = new Map<string, ThoughtTraceEntry[]>()
  const solo: ThoughtTraceEntry[] = []
  for (const entry of input.mindTrace) {
    const match = entry.meta?.match(/(?:^|\s)cycle=([^\s·]+)/)
    if (entry.kind === 'mind' && match?.[1]) {
      const list = cycles.get(match[1])
      if (list) list.push(entry)
      else cycles.set(match[1], [entry])
    } else {
      solo.push(entry)
    }
  }
  for (const [cycle, entries] of cycles) {
    mindChildren.push({
      id: `mind:cycle:${cycle}`,
      label: copy.thoughtCycle.replace('{{n}}', cycle),
      kind: 'mind',
      children: entries.map((entry) => leaf(entry)),
    })
  }
  for (const entry of solo) mindChildren.push(leaf(entry))
  if (input.mindActive) {
    mindChildren.push({
      id: 'mind:active',
      label: copy.traceKindMind,
      kind: 'mind',
      text: copy.thinking,
      pending: true,
      children: [],
    })
  }
  if (mindChildren.length) {
    roots.push({
      id: 'mind:root',
      label: copy.traceKindMind,
      kind: 'root',
      children: mindChildren,
    })
  }

  const pendingThoughtText = input.pendingInner.trim()
  const pendingThought =
    pendingThoughtText || input.innerActive
      ? {
          id: 'pending:inner',
          label: copy.traceKindThought,
          kind: 'thought' as const,
          text: pendingThoughtText || copy.thinking,
          pending: true,
          children: [],
        }
      : undefined
  const pendingBranches = groupedBranches('pending', input.pendingTrace, pendingThought)
  if (pendingBranches.length) {
    roots.push({
      id: 'pending:root',
      label: copy.thoughtRootCurrent,
      kind: 'root',
      children: pendingBranches,
    })
  }

  return roots
}
