import { useEffect, useRef } from 'react'
import { Header } from '@/components/Header'
import { ModelGate } from '@/components/ModelGate'
import { LoadingPanel } from '@/components/LoadingPanel'
import { ErrorPanel } from '@/components/ErrorPanel'
import { ChatArea } from '@/components/ChatArea'
import { Composer } from '@/components/Composer'
import { SettingsDialog } from '@/components/SettingsDialog'
import { InfoDialog } from '@/components/InfoDialog'
import { ConfirmDialogs } from '@/components/ConfirmDialogs'
import { OnboardingDialog } from '@/components/OnboardingDialog'
import { CalcPromptDialog } from '@/components/CalcPromptDialog'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export default function App() {
  const phase = useChatStore((s) => s.phase)
  const init = useChatStore((s) => s.init)
  const setInput = useChatStore((s) => s.setInput)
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

  const handleExample = (text: string) => {
    setInput(text)
    textareaRef.current?.focus()
  }

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-background text-foreground">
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
        {phase === 'ready' ? (
          <>
            <ChatArea onExample={handleExample} />
            <Composer textareaRef={textareaRef} />
          </>
        ) : null}
      </main>
      <SettingsDialog />
      <InfoDialog />
      <ConfirmDialogs />
      <OnboardingDialog />
      <CalcPromptDialog />
    </div>
  )
}
