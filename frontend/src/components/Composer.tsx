import { useEffect, type RefObject } from 'react'
import { Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function Composer({ textareaRef }: { textareaRef: RefObject<HTMLTextAreaElement | null> }) {
  const phase = useChatStore((s) => s.phase)
  const manifest = useChatStore((s) => s.manifest)
  const input = useChatStore((s) => s.input)
  const busy = useChatStore((s) => s.busy)
  const status = useChatStore((s) => s.status)
  const setInput = useChatStore((s) => s.setInput)
  const send = useChatStore((s) => s.send)

  const ready = phase === 'ready'
  const canSend = ready && input.trim().length > 0

  useEffect(() => {
    if (ready && !busy) textareaRef.current?.focus()
  }, [ready, busy, textareaRef])

  const submit = () => {
    if (!canSend) return
    void send()
  }

  return (
    <footer className="shrink-0 border-t bg-background">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-1.5 px-4 py-3">
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            disabled={!ready}
            rows={1}
            aria-label={copy.inputLabel}
            placeholder={manifest?.placeholder || copy.placeholder}
            className="field-sizing-content max-h-40 min-h-11 flex-1 resize-none py-2.5 text-[15px] leading-relaxed"
          />
          <Button
            type="submit"
            size="lg"
            className="h-11 shrink-0 gap-1.5 px-3.5 sm:h-10"
            disabled={!canSend}
            title={busy ? copy.sendInterruptTitle : copy.send}
            aria-label={busy ? copy.sendInterruptTitle : copy.send}
          >
            <Send className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{copy.send}</span>
          </Button>
        </form>
        <p className="text-[11px] leading-snug text-muted-foreground">{copy.shortcutHint}</p>
        <p role="status" aria-live="polite" className="min-h-4 text-xs text-muted-foreground">
          {status}
        </p>
      </div>
    </footer>
  )
}
