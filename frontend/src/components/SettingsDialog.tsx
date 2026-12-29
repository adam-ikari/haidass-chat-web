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
import { APPROX_MODEL_MB, LANG } from '@/lib/config'
import { loadIdentity, saveIdentity, type IdentitySettings } from '@/lib/identity'
import { COPY } from '@/lib/i18n'
import type { ProactiveFrequency } from '@/lib/proactive'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

const FREQUENCIES: { value: ProactiveFrequency; label: string }[] = [
  { value: 'high', label: copy.freqHigh },
  { value: 'medium', label: copy.freqMedium },
  { value: 'low', label: copy.freqLow },
]

function SettingsForm() {
  const cacheState = useChatStore((s) => s.cacheState)
  const memoryCount = useChatStore((s) => s.memoryCount)
  const proactiveEnabled = useChatStore((s) => s.proactiveEnabled)
  const proactiveFrequency = useChatStore((s) => s.proactiveFrequency)
  const notifyEnabled = useChatStore((s) => s.notifyEnabled)
  const notifyPermission = useChatStore((s) => s.notifyPermission)
  const setProactiveEnabled = useChatStore((s) => s.setProactiveEnabled)
  const setProactiveFrequency = useChatStore((s) => s.setProactiveFrequency)
  const setNotifyEnabled = useChatStore((s) => s.setNotifyEnabled)
  const debugShowInner = useChatStore((s) => s.settings.debugShowInner)
  const setSetting = useChatStore((s) => s.setSetting)
  const openSettings = useChatStore((s) => s.openSettings)
  const openAlert = useChatStore((s) => s.openAlert)
  const openInfo = useChatStore((s) => s.openInfo)
  const [identity, setIdentity] = useState<IdentitySettings>(() => loadIdentity())

  const updateIdentity = (patch: Partial<IdentitySettings>) => {
    setIdentity((prev) => saveIdentity({ ...prev, ...patch }))
  }

  return (
    <>
       <DialogHeader>
         <DialogTitle>{copy.settingsTitle}</DialogTitle>
         <DialogDescription>{copy.settingsDesc}</DialogDescription>
       </DialogHeader>
 
       <div className="flex flex-col gap-2">
         <h3 className="text-sm font-medium">{copy.identitySectionTitle}</h3>
         <div className="grid gap-3 sm:grid-cols-2">
           <div className="flex flex-col gap-1.5">
             <Label htmlFor="identity-ai">{copy.identityAiLabel}</Label>
             <Input
               id="identity-ai"
               value={identity.ai}
               placeholder={copy.identityAiPlaceholder}
               maxLength={120}
               onChange={(e) => updateIdentity({ ai: e.target.value })}
               className="h-11 sm:h-9"
             />
           </div>
           <div className="flex flex-col gap-1.5">
             <Label htmlFor="identity-user">{copy.identityUserLabel}</Label>
             <Input
               id="identity-user"
               value={identity.user}
               placeholder={copy.identityUserPlaceholder}
               maxLength={40}
               onChange={(e) => updateIdentity({ user: e.target.value })}
               className="h-11 sm:h-9"
             />
           </div>
         </div>
         <p className="text-xs leading-relaxed text-muted-foreground">{copy.identityHint}</p>
       </div>
 
       <div className="flex flex-col gap-2 border-t pt-4">
         <h3 className="text-sm font-medium">{copy.proactiveSectionTitle}</h3>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm">{copy.proactiveLabel}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.proactiveHint}</p>
          </div>
          <Button
            type="button"
            role="switch"
            aria-checked={proactiveEnabled}
            aria-label={copy.proactiveLabel}
            variant={proactiveEnabled ? 'secondary' : 'outline'}
            size="sm"
            className="h-11 shrink-0 px-3 sm:h-9"
            onClick={() => setProactiveEnabled(!proactiveEnabled)}
          >
            {proactiveEnabled ? copy.proactiveOn : copy.proactiveOff}
          </Button>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-sm">{copy.proactiveFreqLabel}</span>
          <div
            role="radiogroup"
            aria-label={copy.proactiveFreqLabel}
            className="flex items-center gap-1 rounded-md border p-1"
          >
            {FREQUENCIES.map((f) => {
              const active = proactiveFrequency === f.value
              return (
                <Button
                  key={f.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  variant={active ? 'secondary' : 'ghost'}
                  size="sm"
                  className="h-11 min-w-12 px-2.5 sm:h-9"
                  onClick={() => setProactiveFrequency(f.value)}
                >
                  {f.label}
                </Button>
              )
            })}
          </div>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{copy.freqHint}</p>
        <div className="flex items-center justify-between gap-3 border-t pt-3">
          <div className="min-w-0">
            <p className="text-sm">{copy.notifyLabel}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.notifyHint}</p>
            {notifyPermission === 'unsupported' ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{copy.notifyUnsupported}</p>
            ) : null}
            {notifyPermission === 'denied' ? (
              <p className="text-xs leading-relaxed text-muted-foreground">{copy.notifyDenied}</p>
            ) : null}
          </div>
          <Button
            type="button"
            variant={notifyEnabled ? 'secondary' : 'outline'}
            size="sm"
            className="h-11 shrink-0 px-3 sm:h-9"
            aria-pressed={notifyEnabled}
            disabled={notifyPermission === 'unsupported'}
            onClick={() => void setNotifyEnabled(!notifyEnabled)}
          >
            {notifyEnabled ? copy.notifyOn : copy.notifyOff}
          </Button>
        </div>
      </div>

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
      </div>

      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-sm font-medium">{copy.debugSectionTitle}</h3>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm">{copy.debugInnerLabel}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.debugInnerHint}</p>
          </div>
          <Button
            type="button"
            role="switch"
            aria-checked={debugShowInner}
            aria-label={copy.debugInnerLabel}
            variant={debugShowInner ? 'secondary' : 'outline'}
            size="sm"
            className="h-11 shrink-0 px-3 sm:h-9"
            onClick={() => setSetting('debugShowInner', !debugShowInner)}
          >
            {debugShowInner ? copy.debugInnerOn : copy.debugInnerOff}
          </Button>
        </div>
      </div>

      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-sm font-medium">{copy.legalSectionTitle}</h3>
        <p className="text-xs leading-relaxed text-muted-foreground">{copy.legalHint}</p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-11 px-3 sm:h-9"
            onClick={() => openInfo('privacy')}
          >
            {copy.legalPrivacy}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-11 px-3 sm:h-9"
            onClick={() => openInfo('terms')}
          >
            {copy.legalTerms}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-11 px-3 sm:h-9"
            onClick={() => openInfo('license')}
          >
            {copy.legalLicense}
          </Button>
        </div>
      </div>

      <div className="sticky bottom-0 -mx-4 -mb-4 mt-1 flex items-center justify-end border-t bg-popover px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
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
