import { useEffect, useRef, useState, type RefObject } from 'react'
import { ImagePlus, Mic, Send, Square, Volume2, VolumeX, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { DownloadPromptDialog } from '@/components/DownloadPromptDialog'
import { Textarea } from '@/components/ui/textarea'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { loadAttachmentBlob, type AttachmentMeta } from '@/lib/attachments'
import { VISION_MODEL, getVisionStatus } from '@/lib/vision'
import {
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  getLocalSpeechState,
  installLocalSpeech,
  SPEECH_MODEL,
  getSpokenEchoSource,
  isAssistantSpeaking,
  startRecognition,
  type RecognitionController,
  type RecognitionPhase,
} from '@/lib/speech'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

function PendingThumb({
  attachment,
  onRemove,
  disabled,
}: {
  attachment: AttachmentMeta
  onRemove: (id: string) => void
  disabled: boolean
}) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let alive = true
    let objectUrl: string | null = null
    void loadAttachmentBlob(attachment.id).then((blob) => {
      if (!alive || !blob) return
      objectUrl = URL.createObjectURL(blob)
      setUrl(objectUrl)
    })
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [attachment.id])
  return (
    <div className="relative size-16 shrink-0 overflow-hidden rounded-lg border bg-muted">
      {url ? (
        <img
          src={url}
          alt={copy.imagePreviewAlt}
          className="size-full object-cover"
          data-attachment-preview={attachment.id}
        />
      ) : (
        <span className="flex size-full items-center justify-center px-1 text-[10px] text-muted-foreground">
          {attachment.name.slice(0, 12)}
        </span>
      )}
      <button
        type="button"
        className="absolute top-0.5 right-0.5 flex size-6 items-center justify-center rounded-full bg-background/90 text-foreground shadow-sm focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
        disabled={disabled}
        aria-label={`${copy.removeImage}: ${attachment.name}`}
        title={copy.removeImage}
        onClick={() => onRemove(attachment.id)}
      >
        <X className="size-3.5" aria-hidden="true" />
      </button>
    </div>
  )
}

export function Composer({ textareaRef }: { textareaRef: RefObject<HTMLTextAreaElement | null> }) {
  const phase = useChatStore((s) => s.phase)
  const manifest = useChatStore((s) => s.manifest)
  const input = useChatStore((s) => s.input)
  const busy = useChatStore((s) => s.busy)
  const modelUpdating = useChatStore((s) => s.modelUpdating)
  const visionPrompt = useChatStore((s) => s.visionPrompt)
  const status = useChatStore((s) => s.status)
  const autoSpeak = useChatStore((s) => s.autoSpeak)
  const setInput = useChatStore((s) => s.setInput)
  const send = useChatStore((s) => s.send)
  const setAutoSpeak = useChatStore((s) => s.setAutoSpeak)
  const pendingAttachments = useChatStore((s) => s.pendingAttachments)
  const attachmentError = useChatStore((s) => s.attachmentError)
  const attachFiles = useChatStore((s) => s.attachFiles)
  const removeAttachment = useChatStore((s) => s.removeAttachment)
  const [compact, setCompact] = useState(() => window.matchMedia('(max-width: 639px)').matches)
  const [micActive, setMicActive] = useState(false)
  const [recPhase, setRecPhase] = useState<RecognitionPhase>('idle')
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const recRef = useRef<RecognitionController | null>(null)
  const baseRef = useRef('')
  const fileRef = useRef<HTMLInputElement | null>(null)
  const [visionReady, setVisionReady] = useState<boolean | null>(null)
  const [speechPromptOpen, setSpeechPromptOpen] = useState(false)
  const [speechPromptBusy, setSpeechPromptBusy] = useState(false)
  const [speechPromptPct, setSpeechPromptPct] = useState(0)
  const [speechPromptError, setSpeechPromptError] = useState<string | null>(null)

  const ready = phase === 'ready'
  const canSend =
    ready && !modelUpdating && (input.trim().length > 0 || pendingAttachments.length > 0)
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

  const lastEchoAtRef = useRef(0)
  const echoSource = () => {
    const parts = [
      getSpokenEchoSource(),
      useChatStore.getState().streaming,
      [...useChatStore.getState().messages].reverse().find((m) => m.role === 'assistant')?.content ?? '',
    ]
    return parts.join(' ').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
  }

  const isLikelyEcho = (transcript: string): boolean => {
    if (!isAssistantSpeaking() && !getSpokenEchoSource()) return false
    const source = echoSource()
    const text = transcript.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')
    if (!source || !text) return false
    if (source.includes(text)) return true
    if (text.length < 3) return false
    let hits = 0
    let total = 0
    for (let i = 0; i < text.length - 1; i++) {
      total++
      if (source.includes(text.slice(i, i + 2))) hits++
    }
    return total > 0 && hits / total >= 0.65
  }

  useEffect(() => {
    if (!pendingAttachments.length) return
    let alive = true
    getVisionStatus()
      .then((s) => {
        if (alive) setVisionReady(s.cached && s.enabled)
      })
      .catch(() => {
        if (alive) setVisionReady(false)
      })
    return () => {
      alive = false
    }
  }, [pendingAttachments.length, visionPrompt])

  const submit = () => {
    if (!canSend) return
    void send()
  }

  const startListening = () => {
    baseRef.current = useChatStore.getState().input.trim()
    const controller = startRecognition({
      onInterim: (transcript) => {
        if (isLikelyEcho(transcript)) {
          lastEchoAtRef.current = performance.now()
          return
        }
        useChatStore.getState().bargeIn()
        const base = baseRef.current
        const sep = base && LANG === 'en' ? ' ' : ''
        setInput(base ? `${base}${sep}${transcript}` : transcript)
      },
      onFinal: (transcript) => {
        if (isLikelyEcho(transcript)) {
          lastEchoAtRef.current = performance.now()
          return
        }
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

  const toggleMic = async () => {
    if (!canRecognize) return
    if (micActive) {
      recRef.current?.abort()
      recRef.current = null
      setMicActive(false)
      setRecPhase('idle')
      return
    }
    setVoiceError(null)
    const speechState = await getLocalSpeechState()
    if (speechState === 'unavailable') {
      setVoiceError(copy.speechUnavailable)
      return
    }
    if (speechState === 'downloading') {
      setVoiceError(copy.speechDownloading)
      return
    }
    if (speechState === 'downloadable') {
      await useChatStore.getState().beginModelUpdate()
      setSpeechPromptPct(0)
      setSpeechPromptError(null)
      setSpeechPromptOpen(true)
      return
    }
    startListening()
  }

  const confirmSpeechDownload = async () => {
    if (speechPromptBusy) return
    setSpeechPromptBusy(true)
    setSpeechPromptPct(0)
    setSpeechPromptError(null)
    const store = useChatStore.getState()
    const installed = await installLocalSpeech((got, total) =>
      setSpeechPromptPct(total ? Math.round((got / total) * 100) : 0),
    )
    if (!installed) {
      setSpeechPromptBusy(false)
      setSpeechPromptError(copy.modelDownloadError)
      return
    }
    setSpeechPromptOpen(false)
    setSpeechPromptBusy(false)
    store.endModelUpdate()
    startListening()
  }

  const cancelSpeechPrompt = () => {
    if (speechPromptBusy) return
    setSpeechPromptOpen(false)
    setSpeechPromptError(null)
    useChatStore.getState().endModelUpdate()
  }

  const speechMb = `${(SPEECH_MODEL.totalBytes / 1e6).toFixed(0)} MB`

  return (
    <>
    <footer
      className="shrink-0 border-t bg-background"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-1.5 px-3 py-2.5 sm:px-4 sm:py-3">
        {pendingAttachments.length > 0 ? (
          <div className="flex flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {pendingAttachments.map((a) => (
                <PendingThumb
                  key={a.id}
                  attachment={a}
                  onRemove={(id) => void removeAttachment(id)}
                  disabled={!ready}
                />
              ))}
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground">
              {visionReady === false
                ? copy.imageVisionHint(`${(VISION_MODEL.totalBytes / 1e6).toFixed(0)} MB`)
                : copy.imageOnlyHint}
            </p>
          </div>
        ) : null}
        {attachmentError ? (
          <p className="text-[11px] leading-snug text-destructive" role="alert">
            {attachmentError}
          </p>
        ) : null}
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
            placeholder={compact ? copy.placeholderShort : manifest?.placeholder || copy.placeholder}
            enterKeyHint="send"
            className="field-sizing-content max-h-40 min-h-11 min-w-0 flex-1 resize-none py-2.5 text-base leading-relaxed sm:text-[15px]"
          />
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? [])
              e.target.value = ''
              if (files.length) void attachFiles(files)
            }}
          />
          <Button
            type="button"
            variant="outline"
            size="icon-lg"
            className="h-11 w-11 shrink-0 sm:h-10 sm:w-10"
            disabled={!ready || modelUpdating}
            onClick={() => fileRef.current?.click()}
            aria-label={copy.attachImage}
            title={copy.attachImage}
          >
            <ImagePlus className="size-4" aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant={micActive ? 'destructive' : 'outline'}
            size="icon-lg"
            className="h-11 w-11 shrink-0 sm:h-10 sm:w-10"
            disabled={!ready || !canRecognize || modelUpdating}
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
    <DownloadPromptDialog
      open={speechPromptOpen}
      titleId="speech-prompt-title"
      title={copy.speechPromptTitle}
      desc={copy.speechPromptDesc(speechMb)}
      confirmLabel={copy.speechPromptDownload}
      cancelLabel={copy.cancel}
      busy={speechPromptBusy}
      pct={speechPromptPct}
      busyLabel={copy.speechPromptBusy(speechPromptPct)}
      error={speechPromptError}
      onConfirm={() => void confirmSpeechDownload()}
      onCancel={cancelSpeechPrompt}
    />
    </>
  )
}
