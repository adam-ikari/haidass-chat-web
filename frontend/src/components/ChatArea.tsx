import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertCircle,
  ArrowDown,
  Brain,
  ChevronDown,
  ChevronRight,
  Hourglass,
  Lightbulb,
  MessageSquarePlus,
  ShieldCheck,
  Sparkles,
  Workflow,
  X,
  Zap,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { LANG } from '@/lib/config'
import { isEmojiOnly } from '@/lib/expression'
import { loadIdentity, onIdentityChange } from '@/lib/identity'
import { COPY } from '@/lib/i18n'
import type { ChatMessage, ChatMessageAttachment } from '@/lib/inference'
import { loadAttachmentBlob } from '@/lib/attachments'
import { useChatStore } from '@/store/useChatStore'
import type { ThoughtTraceKind } from '@/lib/thought-trace'
import {
  buildThoughtForest,
  thoughtNodeCount,
  type ThoughtNode,
} from '@/lib/thought-tree'

const copy = COPY[LANG]

function StoredAttachmentImage({ attachment }: { attachment: ChatMessageAttachment }) {
  const [url, setUrl] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  useEffect(() => {
    let alive = true
    let objectUrl: string | null = null
    void loadAttachmentBlob(attachment.id).then((blob) => {
      if (!alive) return
      if (!blob) {
        setMissing(true)
        return
      }
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    })
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [attachment.id])
  if (missing) {
    return (
      <span className="inline-flex rounded-lg border bg-background/60 px-2 py-1 text-xs text-muted-foreground">
        {attachment.name}
      </span>
    )
  }
  if (!url) return null
  return (
    <img
      src={url}
      alt={attachment.name || copy.imagePreviewAlt}
      loading="lazy"
      data-message-attachment={attachment.id}
      className="max-h-48 max-w-full rounded-xl border object-contain"
    />
  )
}

function MessageBubble({
  message,
  pending = false,
  assistantName,
}: {
  message: ChatMessage
  pending?: boolean
  assistantName?: string
}) {
  const isUser = message.role === 'user'
  const attachments = message.attachments ?? []
  const showText =
    message.content.length > 0 && !(attachments.length > 0 && message.content === copy.imageMessageFallback)
  const sticker = !isUser && !pending && isEmojiOnly(message.content)
  return (
    <div className={cn('flex flex-col gap-1', isUser ? 'items-end' : 'items-start')}>
      <span className="px-1 text-xs text-muted-foreground">
        {isUser ? copy.you : assistantName || copy.assistant}
      </span>
      <div
        className={cn(
          'max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]',
          isUser
            ? 'bg-primary text-primary-foreground'
            : 'border border-border bg-muted/60 text-foreground',
          sticker && 'border-transparent bg-transparent px-1 py-0 text-[44px] leading-none sm:text-5xl',
          pending && 'text-muted-foreground',
        )}
      >
        {attachments.length > 0 ? (
          <div className="mb-2 flex max-w-full flex-wrap gap-2">
            {attachments.map((a) => (
              <StoredAttachmentImage key={a.id} attachment={a} />
            ))}
          </div>
        ) : null}
        {pending && !message.content ? (
          <span className="inline-flex items-center gap-2">
            <Sparkles className="size-4 motion-safe:animate-pulse" aria-hidden="true" />
            {copy.thinking}
          </span>
        ) : showText ? (
          <>
            {message.content}
            {pending ? (
              <span
                className="ml-0.5 inline-block h-4 w-1.5 translate-y-0.5 bg-current motion-safe:animate-pulse"
                aria-hidden="true"
              />
            ) : null}
          </>
        ) : null}
      </div>
    </div>
  )
}

const KIND_STYLE: Record<
  ThoughtTraceKind,
  { icon: typeof Workflow; node: string; card: string; badge: string }
> = {
  duplex: {
    icon: MessageSquarePlus,
    node: 'border-primary/40 bg-primary/10 text-primary',
    card: 'border-primary/20 bg-primary/[0.04]',
    badge: 'border-primary/25 bg-primary/10 text-foreground',
  },
  fast: {
    icon: Zap,
    node: 'border-primary/50 bg-primary text-primary-foreground',
    card: 'border-primary/20 bg-primary/[0.05]',
    badge: 'border-primary/25 bg-primary/10 text-foreground',
  },
  slow: {
    icon: Hourglass,
    node: 'border-border bg-secondary text-secondary-foreground',
    card: 'border-border bg-background/70',
    badge: 'border-border bg-secondary text-secondary-foreground',
  },
  jev: {
    icon: Workflow,
    node: 'border-primary/40 bg-primary text-primary-foreground',
    card: 'border-primary/20 bg-primary/[0.04]',
    badge: 'border-primary/25 bg-primary/10 text-foreground',
  },
  thought: {
    icon: Lightbulb,
    node: 'border-dashed border-border bg-background text-muted-foreground',
    card: 'border-dashed border-border bg-background/60 text-muted-foreground',
    badge: 'border-dashed border-border bg-background/60 text-muted-foreground',
  },
  verify: {
    icon: ShieldCheck,
    node: 'border-border bg-secondary text-secondary-foreground',
    card: 'border-border bg-background/70',
    badge: 'border-border bg-secondary text-secondary-foreground',
  },
  mind: {
    icon: Sparkles,
    node: 'border-dashed border-primary/40 bg-primary/10 text-primary',
    card: 'border-dashed border-primary/20 bg-primary/[0.03]',
    badge: 'border-dashed border-primary/25 bg-primary/5 text-foreground',
  },
}

function ThoughtLeaf({ node }: { node: ThoughtNode }) {
  const kind: ThoughtTraceKind = node.kind === 'root' ? 'thought' : node.kind
  const style = KIND_STYLE[kind] ?? KIND_STYLE.thought
  const Icon = style.icon
  const running = node.pending || node.status === 'running'
  return (
    <div
      className={cn(
        'min-w-0 flex-1 rounded-xl border px-3 py-2',
        style.card,
        node.pending && 'border-dashed border-primary/30',
      )}
      data-thought-leaf={node.kind}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            'flex size-5 shrink-0 items-center justify-center rounded-full border',
            style.node,
          )}
        >
          <Icon className="size-3" aria-hidden="true" />
        </span>
        <span
          className={cn(
            'rounded-md border px-1.5 py-0.5 text-[10px] font-medium',
            style.badge,
          )}
        >
          {node.label}
        </span>
        {running ? (
          <span
            className="size-1.5 rounded-full bg-primary motion-safe:animate-pulse"
            aria-hidden="true"
          />
        ) : null}
        {node.parallel ? (
          <span className="rounded-md border border-dashed border-border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground">
            {copy.traceParallel}
          </span>
        ) : null}
        {typeof node.durationMs === 'number' ? (
          <span className="rounded-md border border-border/70 bg-background px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
            {copy.traceElapsed(Math.round(node.durationMs))}
          </span>
        ) : null}
      </div>
      <p
        className={cn(
          'mt-1.5 text-[13px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]',
          kind === 'thought' ? 'text-muted-foreground' : 'text-foreground',
        )}
      >
        {node.text}
      </p>
      {node.meta ? (
        <p className="mt-2 rounded-md border border-border/60 bg-background/60 px-2 py-1 font-mono text-[10px] leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
          {node.meta}
        </p>
      ) : null}
    </div>
  )
}

function containsPending(node: ThoughtNode): boolean {
  return !!node.pending || node.status === 'running' || node.children.some(containsPending)
}

function ThoughtBranch({
  node,
  depth,
  collapsed,
  onToggle,
}: {
  node: ThoughtNode
  depth: number
  collapsed: Set<string>
  onToggle: (id: string) => void
}) {
  const connector = cn(
    'relative list-none',
    depth > 0 &&
      'before:absolute before:top-3 before:-left-2.5 before:h-px before:w-2.5 before:bg-border/70',
  )
  if (!node.children.length) {
    return (
      <li className={connector}>
        <ThoughtLeaf node={node} />
      </li>
    )
  }
  const open = !collapsed.has(node.id)
  const count = thoughtNodeCount(node)
  const style = node.kind === 'root' ? null : KIND_STYLE[node.kind]
  const Icon = style?.icon ?? Brain
  const toggleLabel = (open ? copy.thoughtCollapse : copy.thoughtExpand).replace(
    '{{label}}',
    node.label,
  )
  return (
    <li className={connector}>
      <button
        type="button"
        onClick={() => onToggle(node.id)}
        aria-expanded={open}
        aria-label={`${toggleLabel} · ${copy.thoughtTotal.replace('{{count}}', String(count))}`}
        className={cn(
          'flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors hover:bg-background focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
          node.kind === 'root'
            ? 'border-border/80 bg-background/70'
            : 'border-border/50 bg-background/30',
        )}
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
        <span
          className={cn(
            'flex size-5 shrink-0 items-center justify-center rounded-full border',
            style ? style.node : 'border-border bg-background text-muted-foreground',
          )}
        >
          <Icon className="size-3" aria-hidden="true" />
        </span>
        <span className="min-w-0 flex-1 truncate text-xs font-medium text-foreground">
          {node.label}
        </span>
        <span className="shrink-0 rounded-full border border-border bg-background px-1.5 py-0.5 text-[10px] tabular-nums text-muted-foreground">
          {count}
        </span>
      </button>
      {open ? (
        <ul className="mt-1.5 ml-2.5 flex list-none flex-col gap-2 border-l border-border/70 pl-2.5">
          {node.children.map((child) => (
            <ThoughtBranch
              key={child.id}
              node={child}
              depth={depth + 1}
              collapsed={collapsed}
              onToggle={onToggle}
            />
          ))}
        </ul>
      ) : null}
    </li>
  )
}

function ThoughtPanel({
  nodes,
  className,
  onClose,
}: {
  nodes: ThoughtNode[]
  className?: string
  onClose?: () => void
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set())
  const scrollRef = useRef<HTMLDivElement>(null)
  const nearBottom = useRef(true)
  const total = nodes.reduce((sum, node) => sum + thoughtNodeCount(node), 0)
  const pending = nodes.some(containsPending)
  useEffect(() => {
    const el = scrollRef.current
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight
  }, [nodes])
  const toggle = (id: string) => {
    setCollapsed((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  return (
    <aside
      aria-label={copy.innerActivityLabel}
      data-inner-activity="true"
      className={cn('flex min-h-0 shrink-0 flex-col bg-muted/20', className)}
    >
      <header className="flex shrink-0 items-center gap-2 border-b border-border bg-background/40 px-3.5 py-2.5">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-foreground">
          <Brain className="size-3.5" aria-hidden="true" />
        </span>
        <span
          className="min-w-0 flex-1 truncate text-xs font-medium text-foreground"
          title={copy.thoughtTreeHint}
        >
          {copy.innerActivityLabel}
        </span>
        {total > 0 ? (
          <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
            {copy.thoughtTotal.replace('{{count}}', String(total))}
          </span>
        ) : null}
        {pending ? (
          <span
            title={copy.thinking}
            className="inline-flex h-5 shrink-0 items-center rounded-full border border-dashed border-border bg-background px-1.5"
          >
            <Sparkles className="size-2.5 motion-safe:animate-pulse" aria-hidden="true" />
          </span>
        ) : null}
        {onClose ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="size-11 shrink-0 sm:size-7"
            aria-label={copy.close}
            onClick={onClose}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        ) : null}
      </header>
      <div
        ref={scrollRef}
        onScroll={(event) => {
          const el = event.currentTarget
          nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48
        }}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain px-3 py-3"
      >
        {nodes.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-background/40 px-4 py-8 text-center">
            <span className="flex size-8 items-center justify-center rounded-full border border-dashed border-border bg-background text-muted-foreground">
              <Brain className="size-4" aria-hidden="true" />
            </span>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {copy.innerActivityEmpty}
            </p>
          </div>
        ) : (
          <ul className="flex flex-col gap-3" data-thought-tree="true">
            {nodes.map((node) => (
              <ThoughtBranch
                key={node.id}
                node={node}
                depth={0}
                collapsed={collapsed}
                onToggle={toggle}
              />
            ))}
          </ul>
        )}
      </div>
    </aside>
  )
}

export function ThoughtSidebar({
  className,
  onClose,
}: {
  className?: string
  onClose?: () => void
}) {
  const messages = useChatStore((s) => s.messages)
  const innerMap = useChatStore((s) => s.innerMap)
  const thoughtTraceMap = useChatStore((s) => s.thoughtTraceMap)
  const pendingTrace = useChatStore((s) => s.pendingTrace)
  const pendingInner = useChatStore((s) => s.pendingInner)
  const innerActive = useChatStore((s) => s.innerActive)
  const mindTrace = useChatStore((s) => s.mindTrace)
  const mindActive = useChatStore((s) => s.mindActive)
  const debugShowInner = useChatStore((s) => s.settings.debugShowInner)
  const nodes = useMemo(
    () =>
      buildThoughtForest({
        messages,
        innerMap,
        thoughtTraceMap,
        pendingTrace,
        pendingInner,
        innerActive,
        mindTrace,
        mindActive,
      }),
    [
      messages,
      innerMap,
      thoughtTraceMap,
      pendingTrace,
      pendingInner,
      innerActive,
      mindTrace,
      mindActive,
    ],
  )
  if (!debugShowInner) return null
  return <ThoughtPanel nodes={nodes} className={className} onClose={onClose} />
}

export function MobileThoughtDialog() {
  const open = useChatStore((s) => s.mobileThoughtOpen)
  const openMobileThought = useChatStore((s) => s.openMobileThought)
  const debugShowInner = useChatStore((s) => s.settings.debugShowInner)

  useEffect(() => {
    if (!debugShowInner && open) openMobileThought(false)
  }, [debugShowInner, open, openMobileThought])

  if (!debugShowInner) return null

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) openMobileThought(false)
      }}
    >
      <DialogContent
        showCloseButton={false}
        className="flex h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)] w-[calc(100vw-1rem)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:h-[85dvh] sm:max-h-[85dvh] sm:w-auto sm:max-w-lg xl:hidden"
      >
        <DialogTitle className="sr-only">{copy.innerActivityLabel}</DialogTitle>
        <ThoughtSidebar
          className="h-full min-h-0 w-full flex-1 border-0 bg-background"
          onClose={() => openMobileThought(false)}
        />
      </DialogContent>
    </Dialog>
  )
}

export function ChatArea() {
  const messages = useChatStore((s) => s.messages)
  const streaming = useChatStore((s) => s.streaming)
  const queuedUserMessages = useChatStore((s) => s.queuedUserMessages)
  const busy = useChatStore((s) => s.busy)
  const genError = useChatStore((s) => s.genError)
  const [assistantName, setAssistantName] = useState(() => loadIdentity().ai)
  const [atBottom, setAtBottom] = useState(true)
  const scrollRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(true)
  const userCountRef = useRef(0)
  const userCount = messages.reduce((count, m) => count + (m.role === 'user' ? 1 : 0), 0)
 
  useEffect(() => onIdentityChange(() => setAssistantName(loadIdentity().ai)), [])
 
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    if (userCount > userCountRef.current) stickToBottom.current = true
    userCountRef.current = userCount
    if (!stickToBottom.current) return
    el.scrollTop = el.scrollHeight
    setAtBottom(true)
  }, [
    messages,
    streaming,
    busy,
    genError,
    userCount,
  ])
 
  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const near = el.scrollHeight - el.scrollTop - el.clientHeight < 80
    stickToBottom.current = near
    setAtBottom(near)
  }
 
  const jumpToBottom = () => {
    const el = scrollRef.current
    if (!el) return
    stickToBottom.current = true
    setAtBottom(true)
    el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' })
  }
 
  const showWelcome = messages.length === 0 && !busy
 
  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-4 sm:px-4 sm:py-6"
          role="log"
          aria-live="polite"
          aria-busy={busy}
        >
          <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 sm:gap-5">
        {showWelcome ? (
          <section className="flex flex-col gap-4 py-2" aria-labelledby="welcome-title">
            <div className="flex size-10 items-center justify-center rounded-full bg-secondary text-secondary-foreground sm:size-11">
              <Sparkles className="size-5" aria-hidden="true" />
            </div>
            <div className="flex flex-col gap-1.5">
              <h2 id="welcome-title" className="text-lg font-semibold tracking-tight sm:text-xl">
                {copy.welcomeTitle}
              </h2>
              <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
                {copy.welcomeBody}
              </p>
            </div>
          </section>
        ) : null}

        {messages.map((m) => (
          <Fragment key={m.id}>
            <MessageBubble message={m} assistantName={assistantName} />
          </Fragment>
        ))}

        {busy ? (
          <MessageBubble
            message={{ id: 'streaming', role: 'assistant', content: streaming }}
            pending
            assistantName={assistantName}
          />
        ) : null}

        {queuedUserMessages.map((m) => (
          <Fragment key={m.id}>
            <MessageBubble message={m} assistantName={assistantName} />
          </Fragment>
        ))}

        {genError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span className="[overflow-wrap:anywhere]">{genError}</span>
          </div>
        ) : null}
          </div>
        </div>
        {!atBottom && (messages.length > 0 || busy) ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="absolute right-3 bottom-3 h-11 gap-1.5 px-3 shadow-sm sm:right-4"
            onClick={jumpToBottom}
            aria-label={copy.jumpToLatest}
          >
            <ArrowDown className="size-3.5" aria-hidden="true" />
            {copy.jumpToLatest}
          </Button>
        ) : null}
    </div>
  )
}
