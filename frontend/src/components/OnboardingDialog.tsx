import { useState, type ReactNode } from 'react'
import { Bell, BookOpen, Cpu, Dices, Gauge, MessageCircle, Mic, Volume2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { APPROX_MODEL_MB, LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { loadIdentity } from '@/lib/identity'
import { isSpeechRecognitionSupported, SPEECH_MODEL } from '@/lib/speech'
import { CALC_MODEL } from '@/lib/small-model'
import { SLOW_MODEL_TOTAL_BYTES } from '@/lib/slow-model'
import { STORY_MODEL } from '@/lib/story-model'
import { VISION_MODEL } from '@/lib/vision'
import type { ProactiveFrequency } from '@/lib/proactive'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]
const TOTAL_STEPS = 4
const FREQUENCIES: Array<{ value: ProactiveFrequency; label: string }> = [
  { value: 'high', label: copy.freqHigh },
  { value: 'medium', label: copy.freqMedium },
  { value: 'low', label: copy.freqLow },
]
const NAME_PRESETS: Record<string, string[]> = {
  zh: ['小满', '阿澄', '阿禾', '初一', '知夏', '小野'],
  en: ['Mia', 'Noah', 'Ivy', 'Leo', 'Nova', 'Eli'],
}

function sizeMb(bytes: number): string {
  return `${Math.round(bytes / 1e6)} MB`
}

function SwitchRow({
  icon,
  label,
  description,
  checked,
  disabled,
  onToggle,
}: {
  icon: ReactNode
  label: string
  description: string
  checked: boolean
  disabled?: boolean
  onToggle: () => void
}) {
  return (
    <div className="flex items-center justify-between gap-3 border-t pt-4">
      <div className="min-w-0">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          {icon}
          {label}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <Button
        type="button"
        role="switch"
        aria-checked={checked && !disabled}
        aria-label={label}
        variant={checked && !disabled ? 'secondary' : 'outline'}
        size="sm"
        className="h-11 shrink-0 px-3 sm:h-9"
        disabled={disabled}
        onClick={onToggle}
      >
        {checked && !disabled ? copy.notifyOn : copy.notifyOff}
      </Button>
    </div>
  )
}

export function OnboardingDialog() {
  const onboardOpen = useChatStore((s) => s.onboardOpen)
  const notifyPermission = useChatStore((s) => s.notifyPermission)
  const autoSpeakSetting = useChatStore((s) => s.autoSpeak)
  const slowSupported = useChatStore((s) => s.backend === 'webgpu')
  const finishOnboarding = useChatStore((s) => s.finishOnboarding)
  const skipOnboarding = useChatStore((s) => s.skipOnboarding)
  const names = NAME_PRESETS[LANG] ?? NAME_PRESETS.zh
  const [step, setStep] = useState(0)
  const [name, setName] = useState(() => loadIdentity().ai || names[0])
  const [proactive, setProactive] = useState(true)
  const [frequency, setFrequency] = useState<ProactiveFrequency>('medium')
  const [autoSpeak, setAutoSpeak] = useState(autoSpeakSetting)
  const [notify, setNotify] = useState(true)
  const [voice, setVoice] = useState(() => isSpeechRecognitionSupported())
  const [busy, setBusy] = useState(false)
  const notifyUnavailable = notifyPermission === 'unsupported' || notifyPermission === 'denied'
  const voiceSupported = isSpeechRecognitionSupported()

  const rollName = () => {
    const choices = names.filter((n) => n !== name)
    const pool = choices.length ? choices : names
    setName(pool[Math.floor(Math.random() * pool.length)])
  }

  const finish = () => {
    if (busy) return
    setBusy(true)
    void finishOnboarding({
      name: name.trim() || names[0],
      proactive,
      frequency,
      notify: notify && !notifyUnavailable,
      autoSpeak,
      voice: voice && voiceSupported,
    }).finally(() => setBusy(false))
  }

  return (
    <Dialog
      open={onboardOpen}
      onOpenChange={(open) => {
        if (!open && !busy) {
          setStep(0)
          skipOnboarding(name)
        }
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-h-[85dvh] sm:max-w-lg">
        <DialogHeader className="shrink-0 border-b px-4 pt-4 pr-12 pb-3">
          <p className="text-xs font-medium text-muted-foreground">
            {copy.onboardStepLabel(step + 2, TOTAL_STEPS)}
          </p>
          <DialogTitle>{copy.onboardTitle}</DialogTitle>
          <DialogDescription>{copy.onboardDesc}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-gutter:stable]">
        <div className="flex flex-col gap-4">
        {step === 0 ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                <Gauge className="size-4" aria-hidden="true" />
                {copy.onboardProfileTitle}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {copy.onboardProfileDesc}
              </p>
            </div>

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
              <p className="text-xs leading-relaxed text-muted-foreground">
                {copy.onboardNameHint}
              </p>
            </div>

            <SwitchRow
              icon={<MessageCircle className="size-4 shrink-0" aria-hidden="true" />}
              label={copy.onboardProactiveLabel}
              description={copy.onboardProactiveDesc}
              checked={proactive}
              onToggle={() => setProactive(!proactive)}
            />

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

            <SwitchRow
              icon={<Volume2 className="size-4 shrink-0" aria-hidden="true" />}
              label={copy.autoSpeak}
              description={copy.autoSpeakHint}
              checked={autoSpeak}
              onToggle={() => setAutoSpeak(!autoSpeak)}
            />
          </div>
        ) : null}

        {step === 1 ? (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <h3 className="flex items-center gap-1.5 text-sm font-medium">
                <Cpu className="size-4" aria-hidden="true" />
                {copy.onboardModelsTitle}
              </h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {copy.onboardModelsDesc}
              </p>
            </div>

            <div className="flex flex-col gap-1.5 rounded-md border p-3">
              <p className="text-sm font-medium">{copy.onboardModelCoreTitle}</p>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {copy.onboardModelCoreDesc(APPROX_MODEL_MB)}
              </p>
              <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground">
                <BookOpen className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                {copy.onboardKnowledgePrepared}
              </p>
            </div>

            <p className="text-xs font-medium text-muted-foreground">
              {copy.onboardModelOptionalTitle}
            </p>
            <ul className="flex flex-col gap-2">
              <li className="rounded-md border p-2.5">
                <p className="text-sm font-medium">{copy.onboardModelStoryTitle}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {copy.onboardModelStoryDesc(sizeMb(STORY_MODEL.totalBytes))}
                </p>
              </li>
              <li className="rounded-md border p-2.5">
                <p className="text-sm font-medium">{copy.onboardModelCalcTitle}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {copy.onboardModelCalcDesc(
                    sizeMb(CALC_MODEL.totalBytes),
                    Math.round(CALC_MODEL.timeoutMs / 1000),
                  )}
                </p>
              </li>
              <li className="rounded-md border p-2.5">
                <p className="text-sm font-medium">{copy.onboardModelVisionTitle}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {copy.onboardModelVisionDesc(sizeMb(VISION_MODEL.totalBytes))}
                </p>
              </li>
              {slowSupported ? (
                <li className="rounded-md border p-2.5">
                  <p className="text-sm font-medium">{copy.onboardModelSlowTitle}</p>
                  <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    {copy.onboardModelSlowDesc(sizeMb(SLOW_MODEL_TOTAL_BYTES))}
                  </p>
                </li>
              ) : null}
              <li className="rounded-md border p-2.5">
                <p className="text-sm font-medium">{copy.onboardModelSpeechTitle}</p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                  {copy.onboardModelSpeechDesc(sizeMb(SPEECH_MODEL.totalBytes))}
                </p>
              </li>
            </ul>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {copy.onboardModelPerfHint}
            </p>
          </div>
        ) : null}

        {step === 2 ? (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h3 className="text-sm font-medium">{copy.onboardPermissionsTitle}</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">
                {copy.onboardPermissionsDesc}
              </p>
            </div>

            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1">
                <SwitchRow
                  icon={<Bell className="size-4 shrink-0" aria-hidden="true" />}
                  label={copy.onboardNotifyLabel}
                  description={copy.onboardNotifyDesc}
                  checked={notify}
                  disabled={notifyUnavailable}
                  onToggle={() => setNotify(!notify)}
                />
                {notifyPermission === 'unsupported' ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {copy.notifyUnsupported}
                  </p>
                ) : null}
                {notifyPermission === 'denied' ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {copy.notifyDenied}
                  </p>
                ) : null}
              </div>

              <div className="flex flex-col gap-1">
                <SwitchRow
                  icon={<Mic className="size-4 shrink-0" aria-hidden="true" />}
                  label={copy.onboardMicLabel}
                  description={copy.onboardMicDesc(sizeMb(SPEECH_MODEL.totalBytes))}
                  checked={voice}
                  disabled={!voiceSupported}
                  onToggle={() => setVoice(!voice)}
                />
                {!voiceSupported ? (
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    {copy.onboardMicUnsupported}
                  </p>
                ) : null}
              </div>
            </div>

            <p className="text-xs leading-relaxed text-muted-foreground">
              {copy.onboardPermissionsHint}
            </p>
          </div>
        ) : null}

        </div>
        </div>

        <DialogFooter className="mx-0 mb-0 shrink-0 rounded-b-xl border-t bg-popover px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] sm:justify-between sm:gap-2">
          <Button
            type="button"
            variant="ghost"
            className="h-11 sm:h-9"
            disabled={busy}
            onClick={() => skipOnboarding(name)}
          >
            {copy.onboardSkip}
          </Button>
          <div className="flex gap-2">
            {step > 0 ? (
              <Button
                type="button"
                variant="outline"
                className="h-11 sm:h-9"
                disabled={busy}
                onClick={() => setStep(step - 1)}
              >
                {copy.onboardBack}
              </Button>
            ) : null}
            {step < 2 ? (
              <Button
                type="button"
                className="h-11 sm:h-9"
                onClick={() => setStep(step + 1)}
              >
                {copy.onboardNext}
              </Button>
            ) : (
              <Button type="button" className="h-11 sm:h-9" disabled={busy} onClick={finish}>
                {copy.onboardSave}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
