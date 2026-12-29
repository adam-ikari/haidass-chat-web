import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { CALC_MODEL } from '@/lib/small-model'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function CalcPromptDialog() {
  const text = useChatStore((s) => s.calcPrompt)
  const busy = useChatStore((s) => s.calcPromptBusy)
  const pct = useChatStore((s) => s.calcPromptPct)
  const error = useChatStore((s) => s.calcPromptError)
  const confirmDownload = useChatStore((s) => s.confirmCalcModelDownload)
  const cancel = useChatStore((s) => s.cancelCalcModelPrompt)

  useEffect(() => {
    if (!text) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) cancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [text, busy, cancel])

  if (!text) return null
  const mb = `${(CALC_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="calc-prompt-title"
        className="w-full max-w-sm rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg"
      >
        <h2 id="calc-prompt-title" className="text-base font-semibold">
          {copy.calcPromptTitle}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {copy.calcPromptDesc(mb)}
        </p>
        {busy ? (
          <p className="mt-3 text-sm" role="status" aria-live="polite">
            {copy.calcPromptBusy(pct)}
          </p>
        ) : null}
        {error ? (
          <p className="mt-3 text-sm text-destructive" role="alert">
            {error}
          </p>
        ) : null}
        <div className="mt-4 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button
            type="button"
            variant="outline"
            className="h-11 sm:h-9"
            disabled={busy}
            onClick={cancel}
          >
            {copy.calcPromptCancel}
          </Button>
          <Button
            type="button"
            className="h-11 sm:h-9"
            disabled={busy}
            onClick={() => void confirmDownload()}
          >
            {copy.calcPromptDownload}
          </Button>
        </div>
      </div>
    </div>
  )
}
