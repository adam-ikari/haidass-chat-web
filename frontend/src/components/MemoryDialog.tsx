import { useEffect, useMemo, useRef, useState } from 'react'
import { Brain, Search, Trash2 } from 'lucide-react'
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
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import {
  getMemoryInfo,
  listMemoryItems,
  searchMemoryItems,
  type MemoryInfo,
  type MemoryItem,
  type MemorySearchHit,
} from '@/lib/memory'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]
const TIME_FORMAT = new Intl.DateTimeFormat(LANG === 'zh' ? 'zh-CN' : 'en-US', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
})

function formatTime(ts: number): string {
  if (!ts) return ''
  try {
    return TIME_FORMAT.format(new Date(ts))
  } catch {
    return ''
  }
}

function scorePercent(score: number): number {
  return Math.round(Math.max(0, Math.min(1, score)) * 100)
}

export function MemoryDialog() {
  const open = useChatStore((s) => s.memoryOpen)
  const memoryCount = useChatStore((s) => s.memoryCount)
  const openMemory = useChatStore((s) => s.openMemory)
  const openAlert = useChatStore((s) => s.openAlert)
  const [items, setItems] = useState<MemoryItem[]>([])
  const [info, setInfo] = useState<MemoryInfo | null>(null)
  const [query, setQuery] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')
  const [results, setResults] = useState<MemorySearchHit[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState(false)
  const searchSeq = useRef(0)

  useEffect(() => {
    if (!open) {
      searchSeq.current += 1
      setQuery('')
      setSubmittedQuery('')
      setResults(null)
      setSearching(false)
      setSearchError(false)
      return
    }
    setItems(listMemoryItems())
    setInfo(getMemoryInfo())
    setResults(null)
    setSubmittedQuery('')
    setSearchError(false)
  }, [open, memoryCount])

  const rows = useMemo(() => {
    if (results) {
      return results.map((hit) => ({ ...hit.item, score: hit.score }))
    }
    return items.map((item) => ({ ...item, score: undefined as number | undefined }))
  }, [items, results])

  const submitSearch = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const q = query.trim()
    const seq = ++searchSeq.current
    if (!q) {
      setResults(null)
      setSubmittedQuery('')
      setSearchError(false)
      setSearching(false)
      return
    }
    setSearching(true)
    setSearchError(false)
    try {
      const hits = await searchMemoryItems(q)
      if (seq !== searchSeq.current || !open) return
      setResults(hits)
      setSubmittedQuery(q)
    } catch (err) {
      console.warn('memory search failed', err)
      if (seq === searchSeq.current && open) setSearchError(true)
    } finally {
      if (seq === searchSeq.current && open) setSearching(false)
    }
  }

  const clearSearch = () => {
    searchSeq.current += 1
    setQuery('')
    setSubmittedQuery('')
    setResults(null)
    setSearching(false)
    setSearchError(false)
  }

  const clearMemory = () => {
    openMemory(false)
    openAlert('clearMemory')
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) openMemory(false)
      }}
    >
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-h-[85dvh] sm:max-w-2xl">
        <DialogHeader className="shrink-0 border-b px-4 pt-4 pr-12 pb-3">
          <DialogTitle className="flex items-center gap-2">
            <Brain className="size-4" aria-hidden="true" />
            {copy.memoryPageTitle}
          </DialogTitle>
          <DialogDescription>{copy.memoryPageDesc}</DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 [scrollbar-gutter:stable]">
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge
                variant={items.length > 0 ? 'secondary' : 'outline'}
                className="h-6 gap-1 px-2 font-normal"
              >
                {copy.memoryCount(items.length)}
              </Badge>
              {info ? (
                <Badge variant="outline" className="h-6 px-2 font-normal">
                  {info.fallback ? copy.memoryPageFallback : copy.memoryPageSemantic}
                </Badge>
              ) : null}
              {info && info.dim > 0 ? (
                <Badge variant="outline" className="h-6 px-2 font-normal tabular-nums">
                  {copy.memoryPageDims(info.dim)}
                </Badge>
              ) : null}
            </div>

            {items.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-background/40 px-4 py-10 text-center">
                <span className="flex size-9 items-center justify-center rounded-full border border-dashed border-border bg-background text-muted-foreground">
                  <Brain className="size-4" aria-hidden="true" />
                </span>
                <h3 className="text-sm font-medium">{copy.memoryPageEmptyTitle}</h3>
                <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                  {copy.memoryPageEmptyHint}
                </p>
              </div>
            ) : (
              <>
                <form className="flex gap-2" onSubmit={(event) => void submitSearch(event)}>
                  <label htmlFor="memory-search" className="sr-only">
                    {copy.memoryPageSearchLabel}
                  </label>
                  <Input
                    id="memory-search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={copy.memoryPageSearchPlaceholder}
                    className="h-11 min-w-0 flex-1 sm:h-9"
                  />
                  <Button
                    type="submit"
                    size="sm"
                    className="h-11 shrink-0 gap-1.5 px-3 sm:h-9"
                    disabled={searching}
                  >
                    <Search className="size-4" aria-hidden="true" />
                    {copy.memoryPageSearchButton}
                  </Button>
                </form>

                {searching ? (
                  <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                    {copy.memoryPageSearching}
                  </p>
                ) : null}
                {searchError ? (
                  <p className="text-xs text-destructive" role="alert">
                    {copy.memoryPageSearchError}
                  </p>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="text-xs font-medium text-muted-foreground">
                      {results ? copy.memoryPageSearchResults : copy.memoryPageAll}
                    </h3>
                    {results ? (
                      <p className="truncate text-xs text-muted-foreground">
                        “{submittedQuery}”
                      </p>
                    ) : null}
                  </div>
                  {results !== null || query.trim() ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-11 shrink-0 px-2.5 text-xs sm:h-9"
                      onClick={clearSearch}
                    >
                      {copy.memoryPageSearchClear}
                    </Button>
                  ) : null}
                </div>

                {rows.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-border bg-background/40 px-3 py-6 text-center text-xs text-muted-foreground">
                    {copy.memoryPageNoMatches}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-2" data-memory-list="true">
                    {rows.map((item, index) => {
                      const percent = item.score === undefined ? null : scorePercent(item.score)
                      return (
                        <li
                          key={`${item.id}-${index}`}
                          className="flex flex-col gap-2 rounded-lg border bg-background/60 p-3"
                          data-memory-item="true"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <Badge
                              variant={item.role === 'assistant' ? 'secondary' : 'outline'}
                              className="h-5 px-2 text-[10px] font-normal"
                            >
                              {item.role === 'assistant' ? copy.assistant : copy.you}
                            </Badge>
                            {item.ts > 0 ? (
                              <span className="text-[10px] tabular-nums text-muted-foreground">
                                {formatTime(item.ts)}
                              </span>
                            ) : null}
                          </div>
                          <p className="text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                            {item.content}
                          </p>
                          {percent !== null ? (
                            <div
                              className="flex items-center gap-2"
                              aria-label={`${copy.memoryPageRelevance} ${percent}%`}
                            >
                              <span className="shrink-0 text-[10px] text-muted-foreground">
                                {copy.memoryPageRelevance}
                              </span>
                              <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-secondary">
                                <div
                                  className="h-full rounded-full bg-primary"
                                  style={{ width: `${percent}%` }}
                                />
                              </div>
                              <span className="w-8 shrink-0 text-right text-[10px] tabular-nums text-muted-foreground">
                                {percent}%
                              </span>
                            </div>
                          ) : null}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t bg-popover px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {items.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
              onClick={clearMemory}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              {copy.clearMemory}
            </Button>
          ) : (
            <span />
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-11 px-4 sm:h-9"
            onClick={() => openMemory(false)}
          >
            {copy.close}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
