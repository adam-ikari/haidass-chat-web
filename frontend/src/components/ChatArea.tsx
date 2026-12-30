import { Fragment, useEffect, useRef, useState } from 'react'
import { AlertCircle, ArrowDown, Brain, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LANG } from '@/lib/config'
import { isEmojiOnly } from '@/lib/expression'
import { loadIdentity, onIdentityChange } from '@/lib/identity'
import { COPY } from '@/lib/i18n'
import type { ChatMessage, ChatMessageAttachment } from '@/lib/inference'
import { loadAttachmentBlob } from '@/lib/attachments'
import { useChatStore } from '@/store/useChatStore'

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

interface ThoughtEntry {
  id: string
  text: string
}

function ThoughtPanel({
  entries,
  pendingInner,
  innerActive,
  assistantName,
}: {
  entries: ThoughtEntry[]
  pendingInner: string
  innerActive: boolean
  assistantName: string
}) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const showPending = innerActive || pendingInner.length > 0
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [entries, pendingInner, innerActive])
  return (
    <aside
      aria-label={copy.innerActivityLabel}
      data-inner-activity="true"
      className="flex max-h-[38%] min-h-0 w-full shrink-0 flex-col border-t border-border bg-muted/20 md:max-h-none md:w-[320px] md:border-t-0 md:border-l lg:w-[360px]"
    >
      <header className="flex shrink-0 items-center gap-1.5 border-b border-border px-3.5 py-2.5 text-xs font-medium text-muted-foreground">
        <Brain className="size-3.5" aria-hidden="true" />
        <span>{copy.innerActivityLabel}</span>
        {entries.length + (showPending ? 1 : 0) > 0 ? (
          <span className="ml-auto tabular-nums opacity-70">
            {entries.length + (showPending ? 1 : 0)}
          </span>
        ) : null}
      </header>
      <div
        ref={scrollRef}
        className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain px-3.5 py-3"
      >
        {entries.map((entry, index) => (
          <article key={entry.id} className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">
              #{index + 1} · {assistantName || copy.assistant}
            </span>
            <div className="rounded-xl border border-dashed border-border bg-background/50 px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
              {entry.text}
            </div>
          </article>
        ))}
        {showPending ? (
          <article className="flex flex-col gap-1" data-inner-pending="true">
            <span className="text-[11px] text-muted-foreground">
              #{entries.length + 1} · {assistantName || copy.assistant}
            </span>
            <div className="rounded-xl border border-dashed border-border bg-background/50 px-3 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
              {pendingInner ? (
                <>
                  {pendingInner}
                  <span
                    className="ml-0.5 inline-block h-3.5 w-1 translate-y-0.5 bg-current motion-safe:animate-pulse"
                    aria-hidden="true"
                  />
                </>
              ) : (
                <span className="inline-flex items-center gap-2">
                  <Sparkles className="size-3.5 motion-safe:animate-pulse" aria-hidden="true" />
                  {copy.thinking}
                </span>
              )}
            </div>
          </article>
        ) : null}
        {entries.length === 0 && !showPending ? (
          <p className="px-1 text-xs leading-relaxed text-muted-foreground">
            {copy.innerActivityEmpty}
          </p>
        ) : null}
      </div>
    </aside>
  )
}

export function ChatArea() {
  const messages = useChatStore((s) => s.messages)
  const innerMap = useChatStore((s) => s.innerMap)
  const pendingInner = useChatStore((s) => s.pendingInner)
  const innerActive = useChatStore((s) => s.innerActive)
  const debugShowInner = useChatStore((s) => s.settings.debugShowInner)
  const thoughts = debugShowInner
    ? messages.flatMap((m) =>
        m.role === 'assistant' && innerMap[m.id] ? [{ id: m.id, text: innerMap[m.id] }] : [],
      )
    : []
  const streaming = useChatStore((s) => s.streaming)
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
    innerMap,
    pendingInner,
    innerActive,
    debugShowInner,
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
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

        {busy && (streaming || !(debugShowInner && innerActive)) ? (
          <MessageBubble
            message={{ id: 'streaming', role: 'assistant', content: streaming }}
            pending
            assistantName={assistantName}
          />
        ) : null}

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
      {debugShowInner ? (
        <ThoughtPanel
          entries={thoughts}
          pendingInner={pendingInner}
          innerActive={innerActive}
          assistantName={assistantName}
        />
      ) : null}
    </div>
  )
}
