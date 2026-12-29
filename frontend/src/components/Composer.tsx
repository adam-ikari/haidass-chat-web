import { useEffect, useRef, useState, type RefObject } from 'react'
import { Mic, Send, Square, Volume2, VolumeX } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  startRecognition,
  type RecognitionController,
  type RecognitionPhase,
} from '@/lib/speech'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function Composer({ textareaRef }: { textareaRef: RefObject<HTMLTextAreaElement | null> }) {
  const phase = useChatStore((s) => s.phase)
  const manifest = useChatStore((s) => s.manifest)
  const input = useChatStore((s) => s.input)
  const busy = useChatStore((s) => s.busy)
  const status = useChatStore((s) => s.status)
  const autoSpeak = useChatStore((s) => s.autoSpeak)
  const setInput = useChatStore((s) => s.setInput)
  const send = useChatStore((s) => s.send)
  const setAutoSpeak = useChatStore((s) => s.setAutoSpeak)
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 639px)').matches)
  const [micActive, setMicActive] = useState(false)
  const [recPhase, setRecPhase] = useState<RecognitionPhase>('idle')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const recRef = useRef<RecognitionController | null>(null)
  const baseRef = useRef('')

  const ready = phase === 'ready'
  const canSend = ready && input.trim().length > 0
  const listening = recPhase === 'listening'
  const canRecognize = isSpeechRecognitionSupported()
  const canSpeak = isSpeechSynthesisSupported()

  useEffect(() => {
    if (ready && !busy) textareaRef.current?.focus()
  }, [ready, busy, textareaRef])

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)')
    const onChange = () => setCompact(mq.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  useEffect(
    () => () => {
      recRef.current?.abort()
      recRef.current = null
    },
    [],
  )

  const submit = () => {
    if (!canSend) return
    void send()
  }

  const toggleMic = () => {
    if (!canRecognize) return
    if (micActive) {
      recRef.current?.abort()
      recRef.current = null
      setMicActive(false)
      setRecPhase('idle')
      return
    }
    setVoiceError(null)
    baseRef.current = useChatStore.getState().input.trim()
    const controller = startRecognition({
      onInterim: (transcript) => {
        useChatStore.getState().bargeIn()
        const base = baseRef.current
        const sep = base && LANG === 'en' ? ' ' : ''
        setInput(base ? `${base}${sep}${transcript}` : transcript)
      },
      onFinal: (transcript) => {
        useChatStore.getState().bargeIn()
        const base = baseRef.current
        const sep = base && LANG === 'en' ? ' ' : ''
        const text = base ? `${base}${sep}${transcript}` : transcript
        baseRef.current = ''
        setVoiceError(null)
        void send(text)
      },
      onState: setRecPhase,
      onError: (error) => {
        recRef.current = null
        setMicActive(false)
        setRecPhase('idle')
        if (error === 'no-speech') {
          setVoiceError(null)
        } else {
          setVoiceError(error === 'start-timeout' || error === 'start-failed' ? copy.speechTimeout : copy.speechError)
        }
      },
    })
    if (!controller) {
      setVoiceError(copy.micUnsupported)
      return
    }
    useChatStore.getState().bargeIn()
    recRef.current = controller
    setMicActive(true)
  }

  return (
    <footer
      className="shrink-0 border-t bg-background"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-1.5 px-3 py-2.5 sm:px-4 sm:py-3">
        <form
          className="flex items-end gap-1.5 sm:gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <Textarea
            ref={textareaRef}
            value={input}
            onChange={(e) => {
              if (e.target.value !== input) useChatStore.getState().bargeIn()
              setInput(e.target.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                submit()
              }
            }}
            disabled={!ready}
            rows={1}
            aria-label={copy.inputLabel}
            placeholder={compact ? copy.placeholderShort : manifest?.placeholder || copy.placeholder}
            enterKeyHint="send"
            className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none py-2.5 text-base leading-relaxed sm:text-[15px]"
          />
          <Button
            type="button"
            variant={micActive ? 'destructive' : 'outline'}
            size="icon-lg"
            className="h-11 w-11 shrink-0 sm:h-10 sm:w-10"
            disabled={!ready || !canRecognize}
            onClick={toggleMic}
            aria-pressed={micActive}
            aria-label={micActive ? copy.micStop : copy.micStart}
            title={
              canRecognize
                ? micActive
                  ? copy.micStop
                  : copy.micStart
                : copy.micUnsupported
            }
          >
            {micActive ? (
              <Square className="size-4" aria-hidden="true" />
            ) : (
              <Mic className="size-4" aria-hidden="true" />
            )}
          </Button>
          {canSpeak ? (
            <Button
              type="button"
              variant={autoSpeak ? 'secondary' : 'outline'}
              size="icon-lg"
              className="h-11 w-11 shrink-0 sm:h-10 sm:w-10"
              disabled={!ready}
              onClick={() => setAutoSpeak(!autoSpeak)}
              aria-pressed={autoSpeak}
              aria-label={copy.autoSpeak}
              title={copy.autoSpeakHint}
            >
              {autoSpeak ? (
                <Volume2 className="size-4" aria-hidden="true" />
              ) : (
                <VolumeX className="size-4" aria-hidden="true" />
              )}
            </Button>
          ) : null}
          <Button
            type="submit"
            size="lg"
            className="h-11 w-11 shrink-0 gap-1.5 px-0 sm:h-10 sm:w-auto sm:px-3.5"
            disabled={!canSend}
            title={busy ? copy.sendInterruptTitle : copy.send}
            aria-label={busy ? copy.sendInterruptTitle : copy.send}
          >
            <Send className="size-4" aria-hidden="true" />
            <span className="hidden sm:inline">{copy.send}</span>
          </Button>
        </form>
        <p className="hidden text-[11px] leading-snug text-muted-foreground sm:block">{copy.shortcutHint}</p>
        <p className="text-[11px] leading-snug text-muted-foreground sm:hidden">{copy.shortcutHintMobile}</p>
        <p role="status" aria-live="polite" className="min-h-4 text-[11px] leading-snug text-muted-foreground sm:text-xs">
          {voiceError ? (
            <span className="text-destructive">{voiceError}</span>
          ) : (
            <>
              {recPhase === 'starting'
                ? `${copy.starting} · `
                : listening
                  ? `${copy.listening} · `
                  : ''}
              {status}
            </>
          )}
        </p>
      </div>
    </footer>
  )
}
