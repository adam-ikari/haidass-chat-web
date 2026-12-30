import { Database, Download, ShieldCheck } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { APPROX_MODEL_MB, LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { hasSeenOnboarding } from '@/lib/onboarding'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function ModelGate() {
  const gateCached = useChatStore((s) => s.gateCached)
  const gateOutdated = useChatStore((s) => s.gateOutdated)
  const confirmDownload = useChatStore((s) => s.confirmDownload)
  const openInfo = useChatStore((s) => s.openInfo)
  const firstRun = !hasSeenOnboarding()

  return (
    <Card className="w-full max-w-xl shadow-sm">
      <CardHeader>
        <div className="mb-1 flex size-11 items-center justify-center rounded-full bg-secondary text-secondary-foreground">
          <ShieldCheck className="size-5" aria-hidden="true" />
        </div>
        {firstRun ? (
          <p className="text-xs font-medium text-muted-foreground">{copy.gateFirstStep}</p>
        ) : null}
        <CardTitle className="text-xl leading-snug">{copy.gateTitle(copy.modelLabel)}</CardTitle>
        <CardDescription className="text-[15px]">{copy.modelDesc}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div>
          <Badge variant={gateCached ? 'secondary' : 'outline'} className="gap-1.5 py-1">
            {gateCached ? (
              <Database className="size-3.5" aria-hidden="true" />
            ) : (
              <Download className="size-3.5" aria-hidden="true" />
            )}
            {gateCached
              ? copy.gateCached
              : gateOutdated
                ? copy.gateNeedsUpdate(APPROX_MODEL_MB)
                : copy.gateNeedsDownload(APPROX_MODEL_MB)}
          </Badge>
        </div>
        <p className="text-sm leading-relaxed text-muted-foreground">
          {gateCached
            ? copy.gateCachedBody
            : gateOutdated
              ? copy.gateOutdatedBody(APPROX_MODEL_MB)
              : copy.gateBody(APPROX_MODEL_MB)}
        </p>
        {firstRun ? (
          <>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.gateFirstNote}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.gatePerfNote}</p>
          </>
        ) : null}
        <Button
          type="button"
          size="lg"
          className="h-auto min-h-12 w-full whitespace-normal px-4 py-3 text-center text-[15px] leading-snug"
          onClick={() => void confirmDownload()}
        >
          <Download className="size-4 shrink-0" aria-hidden="true" />
          {gateCached
            ? copy.gateConfirmCached(copy.modelLabel)
            : gateOutdated
              ? copy.gateConfirmUpdate(copy.modelLabel, APPROX_MODEL_MB)
              : copy.gateConfirmDownload(copy.modelLabel, APPROX_MODEL_MB)}
        </Button>
      </CardContent>
      <CardFooter className="flex-col items-start gap-2">
        <div className="flex flex-wrap items-center gap-x-3">
          <button
            type="button"
            className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground sm:min-h-8"
            onClick={() => openInfo('privacy')}
          >
            {copy.legalPrivacy}
          </button>
          <button
            type="button"
            className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground sm:min-h-8"
            onClick={() => openInfo('terms')}
          >
            {copy.legalTerms}
          </button>
          <button
            type="button"
            className="inline-flex min-h-11 items-center text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground sm:min-h-8"
            onClick={() => openInfo('license')}
          >
            {copy.legalLicense}
          </button>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{copy.gateNote}</p>
      </CardFooter>
    </Card>
  )
}
