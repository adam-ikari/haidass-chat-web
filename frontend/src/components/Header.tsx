import { Brain, MessagesSquare, Pause, Settings2, SquarePen } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function Header() {
  const phase = useChatStore((s) => s.phase)
  const settingsOpen = useChatStore((s) => s.settingsOpen)
  const debugShowInner = useChatStore((s) => s.settings.debugShowInner)
  const mobileThoughtOpen = useChatStore((s) => s.mobileThoughtOpen)
  const modelUpdatesPending = useChatStore((s) => s.modelUpdatesPending)
  const openSettings = useChatStore((s) => s.openSettings)
  const openMobileThought = useChatStore((s) => s.openMobileThought)
  const pausePage = useChatStore((s) => s.pausePage)
  const requestNewChat = useChatStore((s) => s.requestNewChat)

  return (
    <header
      className="shrink-0 border-b bg-background"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="mx-auto flex w-full max-w-3xl items-start justify-between gap-3 px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="min-w-0 flex-1">
          <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
            <MessagesSquare className="size-4 shrink-0" aria-hidden="true" />
            <span className="truncate">{copy.appName}</span>
          </h1>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground [overflow-wrap:anywhere] sm:hidden">
            {copy.taglineMobile}
          </p>
          <p className="mt-0.5 hidden text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere] sm:block">
            {copy.tagline}
          </p>
        </div>
        {phase === 'ready' ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {debugShowInner ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-11 w-11 gap-1.5 px-0 xl:hidden"
                onClick={() => openMobileThought(true)}
                aria-label={copy.innerActivityLabel}
                aria-expanded={mobileThoughtOpen}
              >
                <Brain className="size-4" aria-hidden="true" />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 w-11 gap-1.5 px-0 sm:h-9 sm:w-auto sm:px-2.5"
              onClick={requestNewChat}
              aria-label={copy.newChat}
            >
              <SquarePen className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{copy.newChat}</span>
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 w-11 gap-1.5 px-0 sm:h-9 sm:w-auto sm:px-2.5"
              onClick={pausePage}
              aria-label={copy.pauseUse}
            >
              <Pause className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{copy.pauseUse}</span>
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 w-11 gap-1.5 px-0 sm:h-9 sm:w-auto sm:px-2.5"
              onClick={() => openSettings(true)}
              aria-label={copy.settings}
              aria-expanded={settingsOpen}
            >
              <span className="relative inline-flex">
                <Settings2 className="size-4" aria-hidden="true" />
                {modelUpdatesPending ? (
                  <span
                    className="absolute -top-1 -right-1 size-2 rounded-full bg-destructive ring-2 ring-background"
                    aria-hidden="true"
                    data-settings-update-dot
                  />
                ) : null}
              </span>
              <span className="hidden sm:inline">{copy.settings}</span>
            </Button>
          </div>
        ) : null}
      </div>
    </header>
  )
}
