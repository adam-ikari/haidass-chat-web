import { PauseCircle, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function PausedPanel() {
  const resumePage = useChatStore((s) => s.resumePage)

  return (
    <div className="flex flex-1 items-center justify-center overflow-y-auto px-4 py-8">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <PauseCircle className="size-10 text-muted-foreground" aria-hidden="true" />
        <h2 className="text-lg font-semibold tracking-tight">{copy.pausedTitle}</h2>
        <p className="text-sm leading-relaxed text-muted-foreground">{copy.pausedBody}</p>
        <Button
          type="button"
          onClick={() => void resumePage()}
          className="mt-1 h-11 px-4 sm:h-9"
        >
          <Play className="size-4" aria-hidden="true" />
          {copy.resumeUse}
        </Button>
      </div>
    </div>
  )
}
