import { DownloadPromptDialog } from '@/components/DownloadPromptDialog'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { VISION_MODEL } from '@/lib/vision'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function VisionPromptDialog() {
  const text = useChatStore((s) => s.visionPrompt)
  const busy = useChatStore((s) => s.visionPromptBusy)
  const pct = useChatStore((s) => s.visionPromptPct)
  const error = useChatStore((s) => s.visionPromptError)
  const confirmDownload = useChatStore((s) => s.confirmVisionModelDownload)
  const cancel = useChatStore((s) => s.cancelVisionPrompt)
  const mb = `${(VISION_MODEL.totalBytes / 1e6).toFixed(0)} MB`

  return (
    <DownloadPromptDialog
      open={!!text}
      titleId="vision-prompt-title"
      title={copy.visionPromptTitle}
      desc={copy.visionPromptDesc(mb)}
      confirmLabel={copy.visionPromptDownload}
      cancelLabel={copy.cancel}
      busy={busy}
      pct={pct}
      busyLabel={copy.visionPromptBusy(pct)}
      error={error}
      onConfirm={() => void confirmDownload()}
      onCancel={cancel}
    />
  )
}
