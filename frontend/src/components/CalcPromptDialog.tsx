import { DownloadPromptDialog } from '@/components/DownloadPromptDialog'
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
  const mb = `${(CALC_MODEL.totalBytes / 1e6).toFixed(0)} MB`

  return (
    <DownloadPromptDialog
      open={!!text}
      titleId="calc-prompt-title"
      title={copy.calcPromptTitle}
      desc={copy.calcPromptDesc(mb)}
      confirmLabel={copy.calcPromptDownload}
      cancelLabel={copy.calcPromptCancel}
      busy={busy}
      pct={pct}
      busyLabel={copy.calcPromptBusy(pct)}
      error={error}
      onConfirm={() => void confirmDownload()}
      onCancel={cancel}
    />
  )
}
