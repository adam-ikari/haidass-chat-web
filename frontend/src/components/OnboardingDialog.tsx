import { useState } from 'react'
import { Bell, Dices, MessageCircle } from 'lucide-react'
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
import { loadIdentity } from '@/lib/identity'
import type { ProactiveFrequency } from '@/lib/proactive'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]
const FREQUENCIES: Array<{ value: ProactiveFrequency; label: string }> = [
  { value: 'high', label: copy.freqHigh },
  { value: 'medium', label: copy.freqMedium },
  { value: 'low', label: copy.freqLow },
]
const NAME_PRESETS: Record<string, string[]> = {
  zh: ['小满', '阿澄', '阿禾', '初一', '知夏', '小野'],
  en: ['Mia', 'Noah', 'Ivy', 'Leo', 'Nova', 'Eli'],
}

export function OnboardingDialog() {
  const onboardOpen = useChatStore((s) => s.onboardOpen)
  const notifyPermission = useChatStore((s) => s.notifyPermission)
  const finishOnboarding = useChatStore((s) => s.finishOnboarding)
  const skipOnboarding = useChatStore((s) => s.skipOnboarding)
  const names = NAME_PRESETS[LANG] ?? NAME_PRESETS.zh
  const [name, setName] = useState(() => loadIdentity().ai || names[0])
  const [proactive, setProactive] = useState(true)
  const [frequency, setFrequency] = useState<ProactiveFrequency>('medium')
  const [notify, setNotify] = useState(true)
  const notifyUnavailable = notifyPermission === 'unsupported' || notifyPermission === 'denied'
  const rollName = () => {
    const choices = names.filter((n) => n !== name)
    const pool = choices.length ? choices : names
    setName(pool[Math.floor(Math.random() * pool.length)])
  }

  return (
    <Dialog
      open={onboardOpen}
      onOpenChange={(open) => {
        if (!open) skipOnboarding(name)
      }}
    >
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-4 overflow-y-auto overscroll-contain sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{copy.onboardTitle}</DialogTitle>
          <DialogDescription>{copy.onboardDesc}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-2">
            <label htmlFor="onboard-name" className="text-sm font-medium">
              {copy.onboardNameLabel}
            </label>
            <div className="flex items-center gap-2">
              <input
                id="onboard-name"
                value={name}
                maxLength={40}
                placeholder={copy.onboardNamePlaceholder}
                onChange={(e) => setName(e.target.value)}
                className="h-11 min-w-0 flex-1 rounded-md border bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11 shrink-0 gap-1.5 px-3 sm:h-9"
                onClick={rollName}
              >
                <Dices className="size-4" aria-hidden="true" />
                {copy.onboardRandom}
              </Button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {names.map((preset) => (
                <Button
                  key={preset}
                  type="button"
                  variant={preset === name ? 'secondary' : 'outline'}
                  size="sm"
                  className="h-11 px-2.5 sm:h-9"
                  aria-pressed={preset === name}
                  onClick={() => setName(preset)}
                >
                  {preset}
                </Button>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.onboardNameHint}</p>
          </div>

          <div className="flex items-center justify-between gap-3 border-t pt-4">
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
            onClick={() => skipOnboarding(name)}
          >
            {copy.onboardSkip}
          </Button>
          <Button
            type="button"
            className="h-11 sm:h-9"
            onClick={() =>
              void finishOnboarding({
                name: name.trim() || names[0],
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
