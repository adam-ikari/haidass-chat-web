import { Loader2 } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function LoadingPanel() {
  const loadText = useChatStore((s) => s.loadText)
  const loadPct = useChatStore((s) => s.loadPct)
  const loadDownloading = useChatStore((s) => s.loadDownloading)

  return (
    <Card className="w-full max-w-xl shadow-sm" role="status" aria-live="polite">
      <CardContent className="flex flex-col gap-4 py-6">
        <div className="flex items-start gap-3">
          <Loader2 className="mt-0.5 size-5 shrink-0 motion-safe:animate-spin" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-[15px] leading-relaxed [overflow-wrap:anywhere]">{loadText}</p>
            {loadDownloading ? (
              <p className="mt-1 text-xs text-muted-foreground">{copy.cachingHint}</p>
            ) : null}
          </div>
          <span className="shrink-0 text-sm tabular-nums text-muted-foreground">{loadPct}%</span>
        </div>
        <Progress
          value={loadPct}
          aria-label={loadText || copy.loadingPreparing}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={loadPct}
          className="h-2"
        />
      </CardContent>
    </Card>
  )
}
