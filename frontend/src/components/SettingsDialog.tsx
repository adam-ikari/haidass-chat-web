import { useState } from 'react'
import { Database, Trash2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { APPROX_MODEL_MB, LANG, defaultSettings, type Settings } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

type FieldKey = keyof Settings

const FIELDS: {
  key: FieldKey
  label: string
  hint: string
  min: number
  max: number
  step: number
}[] = [
  {
    key: 'temperature',
    label: copy.tempLabel,
    hint: copy.tempHint,
    min: 0,
    max: 2,
    step: 0.05,
  },
  { key: 'topP', label: copy.topPLabel, hint: copy.topPHint, min: 0.05, max: 1, step: 0.05 },
  { key: 'maxNew', label: copy.maxNewLabel, hint: copy.maxNewHint, min: 8, max: 512, step: 8 },
  {
    key: 'repPenalty',
    label: copy.repLabel,
    hint: copy.repHint,
    min: 1,
    max: 2,
    step: 0.01,
  },
]

function draftFrom(settings: Settings): Record<FieldKey, string> {
  return {
    temperature: String(settings.temperature),
    topP: String(settings.topP),
    maxNew: String(settings.maxNew),
    repPenalty: String(settings.repPenalty),
  }
}

function SettingsForm() {
  const settings = useChatStore((s) => s.settings)
  const manifest = useChatStore((s) => s.manifest)
  const cacheState = useChatStore((s) => s.cacheState)
  const memoryCount = useChatStore((s) => s.memoryCount)
  const backend = useChatStore((s) => s.backend)
  const fallbackReason = useChatStore((s) => s.fallbackReason)
  const openSettings = useChatStore((s) => s.openSettings)
  const setSetting = useChatStore((s) => s.setSetting)
  const resetSettings = useChatStore((s) => s.resetSettings)
  const openAlert = useChatStore((s) => s.openAlert)
  const [draft, setDraft] = useState<Record<FieldKey, string>>(() => draftFrom(settings))

  const commit = (key: FieldKey) => {
    const raw = draft[key].trim()
    const value = Number(raw)
    if (raw === '' || !Number.isFinite(value)) {
      setDraft((d) => ({ ...d, [key]: String(settings[key]) }))
      return
    }
    setSetting(key, value)
    const clamped = useChatStore.getState().settings[key]
    setDraft((d) => ({ ...d, [key]: String(clamped) }))
  }

  const handleReset = () => {
    resetSettings()
    setDraft(draftFrom(defaultSettings(manifest)))
  }

  const backendLabel =
    backend === 'webgpu'
      ? copy.backendWebGPU
      : backend === 'wasm'
        ? fallbackReason
          ? `${copy.backendWasm} · ${copy.backendFallback}`
          : copy.backendWasm
        : null

  return (
    <>
      <DialogHeader>
        <DialogTitle>{copy.settingsTitle}</DialogTitle>
        <DialogDescription>{copy.settingsDesc}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((f) => (
          <div key={f.key} className="flex flex-col gap-1.5">
            <Label htmlFor={`setting-${f.key}`}>{f.label}</Label>
            <Input
              id={`setting-${f.key}`}
              type="number"
              inputMode="decimal"
              min={f.min}
              max={f.max}
              step={f.step}
              value={draft[f.key]}
              onChange={(e) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
              onBlur={() => commit(f.key)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  commit(f.key)
                  e.currentTarget.blur()
                }
              }}
              aria-describedby={`hint-${f.key}`}
              className="h-11 sm:h-9"
            />
            <p id={`hint-${f.key}`} className="text-xs leading-snug text-muted-foreground">
              {f.hint}
            </p>
          </div>
        ))}
      </div>

      <p className="text-xs leading-relaxed text-muted-foreground">
        {copy.settingsNote(manifest?.maxSeq ?? 2048)}
      </p>

      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-sm font-medium">{copy.memorySectionTitle}</h3>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge
            variant={memoryCount > 0 ? 'secondary' : 'outline'}
            className="h-6 gap-1 px-2 font-normal"
          >
            {copy.memoryCount(memoryCount)}
          </Badge>
          {memoryCount > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
              onClick={() => openAlert('clearMemory')}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              {copy.clearMemory}
            </Button>
          ) : null}
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{copy.memoryHint}</p>
      </div>

      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-sm font-medium">{copy.cacheSectionTitle}</h3>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant={cacheState === 'cached' ? 'secondary' : 'outline'} className="h-6 gap-1 px-2 font-normal">
            <Database className="size-3.5" aria-hidden="true" />
            {cacheState === 'cached' ? copy.cacheCached(APPROX_MODEL_MB) : copy.cacheNone}
          </Badge>
          {cacheState === 'cached' ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
              onClick={() => openAlert('clearCache')}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              {copy.clearCache}
            </Button>
          ) : null}
        </div>
        {backendLabel ? (
          <p className="text-xs leading-relaxed text-muted-foreground">{backendLabel}</p>
        ) : null}
      </div>

      <div className="sticky bottom-0 -mx-4 -mb-4 mt-1 flex flex-wrap items-center justify-between gap-2 border-t bg-popover px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-11 px-3 sm:h-9"
          onClick={handleReset}
        >
          {copy.resetDefaults}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-11 px-3 sm:h-9"
          onClick={() => openSettings(false)}
        >
          {copy.close}
        </Button>
      </div>
    </>
  )
}

export function SettingsDialog() {
  const open = useChatStore((s) => s.settingsOpen)
  const openSettings = useChatStore((s) => s.openSettings)

  return (
    <Dialog open={open} onOpenChange={openSettings}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] gap-3 overflow-y-auto overscroll-contain sm:max-h-[85dvh] sm:gap-4 sm:max-w-lg">
        <SettingsForm />
      </DialogContent>
    </Dialog>
  )
}
