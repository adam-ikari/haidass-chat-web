import { useState } from 'react'
import { Bell, MessageCircle } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import type { ProactiveFrequency } from '@/lib/proactive'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]
const FREQUENCIES: Array<{ value: ProactiveFrequency; label: string }> = [
  { value: 'high', label: copy.freqHigh },
  { value: 'medium', label: copy.freqMedium },
  { value: 'low', label: copy.freqLow },
]

export function OnboardingDialog() {
  const onboardOpen = useChatStore((s) => s.onboardOpen)
  const notifyPermission = useChatStore((s) => s.notifyPermission)
  const finishOnboarding = useChatStore((s) => s.finishOnboarding)
  const skipOnboarding = useChatStore((s) => s.skipOnboarding)
  const [proactive, setProactive] = useState(true)
  const [frequency, setFrequency] = useState<ProactiveFrequency>('medium')
  const [notify, setNotify] = useState(true)
  const notifyUnavailable = notifyPermission === 'unsupported' || notifyPermission === 'denied'

  return (
    <Dialog
      open={onboardOpen}
      onOpenChange={(open) => {
        if (!open) skipOnboarding()
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto overscroll-contain sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy.onboardTitle}</DialogTitle>
          <DialogDescription>{copy.onboardDesc}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <MessageCircle className="size-4 shrink-0" aria-hidden="true" />
                {copy.onboardProactiveLabel}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {copy.onboardProactiveDesc}
              </p>
            </div>
            <Button
              type="button"
              role="switch"
              aria-checked={proactive}
              aria-label={copy.onboardProactiveLabel}
              variant={proactive ? 'secondary' : 'outline'}
              size="sm"
              className="h-11 shrink-0 px-3 sm:h-9"
              onClick={() => setProactive(!proactive)}
            >
              {proactive ? copy.proactiveOn : copy.proactiveOff}
            </Button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm">{copy.onboardFreqLabel}</span>
            <div
              role="radiogroup"
              aria-label={copy.onboardFreqLabel}
              className="flex items-center gap-1 rounded-md border p-1"
            >
              {FREQUENCIES.map((f) => {
                const active = frequency === f.value
                return (
                  <Button
                    key={f.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    variant={active ? 'secondary' : 'ghost'}
                    size="sm"
                    className="h-11 min-w-12 px-2.5 sm:h-9"
                    disabled={!proactive}
                    onClick={() => setFrequency(f.value)}
                  >
                    {f.label}
                  </Button>
                )
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t pt-4">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <Bell className="size-4 shrink-0" aria-hidden="true" />
                {copy.onboardNotifyLabel}
              </p>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {copy.onboardNotifyDesc}
              </p>
              {notifyPermission === 'unsupported' ? (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {copy.notifyUnsupported}
                </p>
              ) : null}
              {notifyPermission === 'denied' ? (
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {copy.notifyDenied}
                </p>
              ) : null}
            </div>
            <Button
              type="button"
              role="switch"
              aria-checked={notify && !notifyUnavailable}
              aria-label={copy.onboardNotifyLabel}
              variant={notify && !notifyUnavailable ? 'secondary' : 'outline'}
              size="sm"
              className="h-11 shrink-0 px-3 sm:h-9"
              disabled={notifyUnavailable}
              onClick={() => setNotify(!notify)}
            >
              {notify && !notifyUnavailable ? copy.notifyOn : copy.notifyOff}
            </Button>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            className="h-11 sm:h-9"
            onClick={() => skipOnboarding()}
          >
            {copy.onboardSkip}
          </Button>
          <Button
            type="button"
            className="h-11 sm:h-9"
            onClick={() =>
              void finishOnboarding({
                proactive,
                frequency,
                notify: notify && !notifyUnavailable,
              })
            }
          >
            {copy.onboardSave}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
