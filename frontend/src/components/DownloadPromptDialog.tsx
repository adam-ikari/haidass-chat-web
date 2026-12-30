import { useEffect, useRef } from 'react'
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
  const dialogRef = useRef<HTMLDivElement>(null)
  const descId = `${titleId}-desc`

  useEffect(() => {
    if (!open) return
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const target = dialogRef.current
    target?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (!busy) onCancel()
        return
      }
      if (e.key !== 'Tab' || !target) return
      const items = Array.from(
        target.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
        ),
      )
      if (items.length === 0) {
        e.preventDefault()
        target.focus()
        return
      }
      const first = items[0]
      const last = items[items.length - 1]
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault()
        last.focus()
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      previous?.focus()
    }
  }, [open, busy, onCancel])

  if (!open) return null
  const width = Math.max(0, Math.min(100, pct))
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descId}
        tabIndex={-1}
        className="w-full max-w-sm overflow-hidden rounded-xl border bg-popover p-4 text-popover-foreground shadow-lg outline-none"
      >
        <h2 id={titleId} className="text-base font-semibold">
          {title}
        </h2>
        <p id={descId} className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {desc}
        </p>
        {busy ? (
          <>
            <p className="sr-only" role="status" aria-live="polite">
              {busyLabel}
            </p>
            <p className="mt-3 text-sm" aria-hidden="true">
              {busyLabel}
            </p>
            <div
              role="progressbar"
              aria-label={busyLabel}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={width}
              aria-valuetext={busyLabel}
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
