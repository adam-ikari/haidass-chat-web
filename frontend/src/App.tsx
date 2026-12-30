import { useEffect, useRef } from 'react'
import { Header } from '@/components/Header'
import { Button } from '@/components/ui/button'
import { ModelGate } from '@/components/ModelGate'
import { LoadingPanel } from '@/components/LoadingPanel'
import { ErrorPanel } from '@/components/ErrorPanel'
import { PausedPanel } from '@/components/PausedPanel'
import { ChatArea, ThoughtSidebar } from '@/components/ChatArea'
import { Composer } from '@/components/Composer'
import { SettingsDialog } from '@/components/SettingsDialog'
import { InfoDialog } from '@/components/InfoDialog'
import { ConfirmDialogs } from '@/components/ConfirmDialogs'
import { OnboardingDialog } from '@/components/OnboardingDialog'
import { CalcPromptDialog } from '@/components/CalcPromptDialog'
import { VisionPromptDialog } from '@/components/VisionPromptDialog'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export default function App() {
  const phase = useChatStore((s) => s.phase)
  const init = useChatStore((s) => s.init)
  const modelUpdateAvailable = useChatStore((s) => s.modelUpdateAvailable)
  const openSettings = useChatStore((s) => s.openSettings)
  const dismissModelUpdate = useChatStore((s) => s.dismissModelUpdate)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', mq.matches)
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [])

  useEffect(() => {
    document.documentElement.lang = copy.htmlLang
    document.title = copy.docTitle
  }, [])

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground xl:flex-row">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <Header />
        <main className="flex min-h-0 flex-1 flex-col overflow-hidden" aria-busy={phase === 'loading'}>
        {phase === 'gate' ? (
          <div className="flex flex-1 items-center justify-center overflow-y-auto px-4 py-8">
            <ModelGate />
          </div>
        ) : null}
        {phase === 'loading' ? (
          <div className="flex flex-1 items-center justify-center overflow-y-auto px-4 py-8">
            <LoadingPanel />
          </div>
        ) : null}
        {phase === 'error' ? (
          <div className="flex flex-1 items-center justify-center overflow-y-auto px-4 py-8">
            <ErrorPanel />
          </div>
        ) : null}
        {phase === 'paused' ? <PausedPanel /> : null}
        {phase === 'ready' ? (
          <>
            {modelUpdateAvailable ? (
              <div
                role="status"
                className="mx-auto flex w-full max-w-3xl shrink-0 flex-wrap items-center justify-between gap-2 px-3 pt-2 sm:px-4"
              >
                <p className="text-xs leading-relaxed text-muted-foreground">{copy.modelUpdateNotice}</p>
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 px-3 sm:h-9"
                    onClick={() => openSettings(true, 'update')}
                  >
                    {copy.modelUpdateAction}
                  </Button>
                  <button
                    type="button"
                    className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground hover:text-foreground sm:size-9"
                    aria-label={copy.close}
                    onClick={dismissModelUpdate}
                  >
                    ×
                  </button>
                </div>
              </div>
            ) : null}
            <ChatArea />
            {phase === 'ready' ? (
              <ThoughtSidebar className="max-h-[38%] w-full border-t border-border xl:hidden" />
            ) : null}
            <Composer textareaRef={textareaRef} />
          </>
        ) : null}
        </main>
      </div>
      {phase === 'ready' ? (
        <ThoughtSidebar className="hidden w-[320px] border-l border-border xl:flex" />
      ) : null}
      <SettingsDialog />
      <InfoDialog />
      <ConfirmDialogs />
      <OnboardingDialog />
      <CalcPromptDialog />
      <VisionPromptDialog />
    </div>
  )
}
