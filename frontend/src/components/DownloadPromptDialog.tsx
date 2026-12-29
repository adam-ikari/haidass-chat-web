import { useEffect } from 'react'
import { Button } from '@/components/ui/button'

interface DownloadPromptDialogProps {
  open: boolean
  titleId: string
  title: string
  desc: string
  confirmLabel: string
  cancelLabel: string
  busy: boolean
  pct: number
  busyLabel: string
  error: string | null
  onConfirm: () => void
  onCancel: () => void
}

export function DownloadPromptDialog({
  open,
  titleId,
  title,
  desc,
  confirmLabel,
  cancelLabel,
  busy,
  pct,
  busyLabel,
  error,
  onConfirm,
  onCancel,
}: DownloadPromptDialogProps) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onCancel])

  if (!open) return null
  const width = Math.max(0, Math.min(100, pct))
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="w-full max-w-sm rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg"
      >
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{desc}</p>
        {busy ? (
          <>
            <p className="mt-3 text-sm" role="status" aria-live="polite">
              {busyLabel}
            </p>
            <div
              role="progressbar"
              aria-label={busyLabel}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={width}
              className="mt-2 h-2 w-full overflow-hidden rounded-full bg-secondary"
            >
              <div
                className="h-full rounded-full bg-primary transition-[width] duration-150 motion-reduce:transition-none"
                style={{ width: `${width}%` }}
              />
            </div>
          </>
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
            onClick={onCancel}
          >
            {cancelLabel}
          </Button>
          <Button
            type="button"
            className="h-11 sm:h-9"
            disabled={busy}
            onClick={onConfirm}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  )
}
