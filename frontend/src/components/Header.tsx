import { MessagesSquare, Settings2, SquarePen, Cpu, Sparkles } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function Header() {
  const phase = useChatStore((s) => s.phase)
  const manifest = useChatStore((s) => s.manifest)
  const backend = useChatStore((s) => s.backend)
  const fallbackReason = useChatStore((s) => s.fallbackReason)
  const busy = useChatStore((s) => s.busy)
  const messages = useChatStore((s) => s.messages)
  const settingsOpen = useChatStore((s) => s.settingsOpen)
  const openSettings = useChatStore((s) => s.openSettings)
  const requestNewChat = useChatStore((s) => s.requestNewChat)

  const backendLabel =
    backend === 'webgpu'
      ? copy.backendWebGPU
      : backend === 'wasm'
        ? fallbackReason
          ? `${copy.backendWasm} · ${copy.backendFallback}`
          : copy.backendWasm
        : null

  const subtitle =
    manifest?.description
      ? `${manifest.description} · ${copy.tagline}`
      : `${copy.modelDesc} · ${copy.tagline}`

  return (
    <header className="shrink-0 border-b bg-background">
      <div className="mx-auto flex w-full max-w-3xl items-start justify-between gap-3 px-4 py-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="flex items-center gap-2 text-base font-semibold tracking-tight">
              <MessagesSquare className="size-4 shrink-0" aria-hidden="true" />
              <span className="truncate">Haidass Chat 2.0</span>
            </h1>
            {backendLabel ? (
              <Badge
                variant="secondary"
                className="h-6 shrink-0 gap-1 px-2 text-[11px] font-normal text-muted-foreground"
                title={backendLabel}
              >
                {backend === 'webgpu' ? (
                  <Sparkles className="size-3" aria-hidden="true" />
                ) : (
                  <Cpu className="size-3" aria-hidden="true" />
                )}
                <span className="hidden sm:inline">{backend === 'webgpu' ? copy.backendWebGPU : copy.backendWasm}</span>
                <span className="sr-only sm:hidden">{backendLabel}</span>
              </Badge>
            ) : null}
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground [overflow-wrap:anywhere]">
            {subtitle}
          </p>
        </div>
        {phase === 'ready' ? (
          <div className="flex shrink-0 items-center gap-1.5">
            {messages.length > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-11 gap-1.5 px-2.5 sm:h-9"
                disabled={busy}
                onClick={requestNewChat}
                aria-label={copy.newChat}
              >
                <SquarePen className="size-4" aria-hidden="true" />
                <span className="hidden xs:inline sm:inline">{copy.newChat}</span>
              </Button>
            ) : null}
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-2.5 sm:h-9"
              onClick={() => openSettings(true)}
              aria-label={copy.settings}
              aria-expanded={settingsOpen}
            >
              <Settings2 className="size-4" aria-hidden="true" />
              <span className="hidden sm:inline">{copy.settings}</span>
            </Button>
          </div>
        ) : null}
      </div>
    </header>
  )
}
