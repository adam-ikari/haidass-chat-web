import { Fragment, useEffect, useRef, useState } from 'react'
import { AlertCircle, Brain, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { LANG } from '@/lib/config'
import { isEmojiOnly } from '@/lib/expression'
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
}: {
  message: ChatMessage
  pending?: boolean
}) {
  const isUser = message.role === 'user'
  const attachments = message.attachments ?? []
  const showText =
    message.content.length > 0 && !(attachments.length > 0 && message.content === copy.imageMessageFallback)
  const sticker = !isUser && !pending && isEmojiOnly(message.content)
  return (
    <div className={cn('flex flex-col gap-1', isUser ? 'items-end' : 'items-start')}>
      <span className="px-1 text-xs text-muted-foreground">{isUser ? copy.you : copy.assistant}</span>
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

function InnerActivityBubble({
  content,
  pending = false,
}: {
  content: string
  pending?: boolean
}) {
  return (
    <div className="flex flex-col items-start gap-1" data-inner-activity="true">
      <span className="inline-flex items-center gap-1 px-1 text-xs text-muted-foreground">
        <Brain className="size-3.5" aria-hidden="true" />
        {copy.innerActivityLabel}
      </span>
      <div className="max-w-[85%] rounded-xl border border-dashed border-border bg-background/40 px-3.5 py-2 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground [overflow-wrap:anywhere]">
        {pending && !content ? (
          <span className="inline-flex items-center gap-2">
            <Sparkles className="size-3.5 motion-safe:animate-pulse" aria-hidden="true" />
            {copy.thinking}
          </span>
        ) : (
          <>
            {content}
            {pending ? (
              <span
                className="ml-0.5 inline-block h-3.5 w-1 translate-y-0.5 bg-current motion-safe:animate-pulse"
                aria-hidden="true"
              />
            ) : null}
          </>
        )}
      </div>
    </div>
  )
}

export function ChatArea({ onExample }: { onExample: (text: string) => void }) {
  const messages = useChatStore((s) => s.messages)
  const innerMap = useChatStore((s) => s.innerMap)
  const pendingInner = useChatStore((s) => s.pendingInner)
  const innerActive = useChatStore((s) => s.innerActive)
  const debugShowInner = useChatStore((s) => s.settings.debugShowInner)
  const streaming = useChatStore((s) => s.streaming)
  const busy = useChatStore((s) => s.busy)
  const genError = useChatStore((s) => s.genError)
  const examples = useChatStore((s) => s.manifest?.examples ?? [])
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, innerMap, pendingInner, innerActive, debugShowInner, streaming, busy, genError])

  const showWelcome = messages.length === 0 && !busy

  return (
    <div
      ref={scrollRef}
      className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain px-3 py-4 sm:px-4 sm:py-6"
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
            <div className="flex flex-col gap-2">
              {examples.map((prompt) => (
                <Button
                  key={prompt}
                  type="button"
                  variant="outline"
                  className="h-auto min-h-11 w-full justify-start whitespace-normal px-3 py-2.5 text-left text-sm leading-snug font-normal"
                  onClick={() => onExample(prompt)}
                >
                  {prompt}
                </Button>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">{copy.exampleHint}</p>
          </section>
        ) : null}

        {messages.map((m) => (
          <Fragment key={m.id}>
            {debugShowInner && m.role === 'assistant' && innerMap[m.id] ? (
              <InnerActivityBubble content={innerMap[m.id]} />
            ) : null}
            <MessageBubble message={m} />
          </Fragment>
        ))}

        {debugShowInner && (innerActive || pendingInner) ? (
          <InnerActivityBubble content={pendingInner} pending={innerActive} />
        ) : null}

        {busy && (streaming || !(debugShowInner && innerActive)) ? (
          <MessageBubble
            message={{ id: 'streaming', role: 'assistant', content: streaming }}
            pending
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
  )
}
