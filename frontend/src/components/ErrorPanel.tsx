import { AlertTriangle, RefreshCw, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function ErrorPanel() {
  const error = useChatStore((s) => s.error)
  const errorDetail = useChatStore((s) => s.errorDetail)
  const retryLoad = useChatStore((s) => s.retryLoad)
  const clearCacheAndRetry = useChatStore((s) => s.clearCacheAndRetry)

  return (
    <Card className="w-full max-w-xl border-destructive/40 shadow-sm" role="alert">
      <CardHeader>
        <div className="mb-1 flex size-11 items-center justify-center rounded-full bg-destructive/10 text-destructive">
          <AlertTriangle className="size-5" aria-hidden="true" />
        </div>
        <CardTitle className="text-xl">{copy.errorLoadTitle}</CardTitle>
        <CardDescription className="text-[15px] leading-relaxed">
          {error || copy.errorLoadBody}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {errorDetail ? (
          <details className="rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
            <summary className="cursor-pointer select-none font-medium">{copy.errorDetailLabel}</summary>
            <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap break-words font-mono text-[11px]">
              {errorDetail}
            </pre>
          </details>
        ) : null}
      </CardContent>
      <CardFooter className="flex flex-col gap-2 sm:flex-row">
        <Button
          type="button"
          className="h-11 w-full sm:h-9 sm:w-auto"
          onClick={() => void retryLoad()}
        >
          <RefreshCw className="size-4" aria-hidden="true" />
          {copy.retry}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-auto min-h-11 w-full whitespace-normal px-3 py-2 sm:h-9 sm:w-auto"
          onClick={() => void clearCacheAndRetry()}
        >
          <Trash2 className="size-4 shrink-0" aria-hidden="true" />
          {copy.clearAndRetry}
        </Button>
      </CardFooter>
    </Card>
  )
}
