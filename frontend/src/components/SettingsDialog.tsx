import { type KeyboardEvent as ReactKeyboardEvent, useCallback, useEffect, useRef, useState } from 'react'
import { Brain, Database, Download, RefreshCw, Trash2 } from 'lucide-react'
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
import { Switch } from '@/components/ui/switch'
import { Label } from '@/components/ui/label'
import { APPROX_MODEL_MB, LANG } from '@/lib/config'
import { loadIdentity, saveIdentity, type IdentitySettings } from '@/lib/identity'
import { COPY } from '@/lib/i18n'
import {
  deleteKnowledgePack,
  formatPackSize,
  getKnowledgePackStates,
  installKnowledgePack,
  setKnowledgePackEnabled,
  type KnowledgePackState,
} from '@/lib/knowledge'
import {
  CALC_MODEL,
  deleteSmallModel,
  downloadSmallModel,
  getSmallModelStatus,
  type SmallModelStatus,
} from '@/lib/small-model'
import {
  SLOW_MODEL_TOTAL_BYTES,
  deleteSlowModel,
  downloadSlowModel,
  getSlowModelStatus,
} from '@/lib/slow-model'
import {
  SPEECH_MODEL,
  deleteLocalSpeech,
  installLocalSpeech,
  isSpeechRecognitionSupported,
} from '@/lib/speech'
import {
  deleteLocalTts,
  getLocalTtsStatus,
  installLocalTts,
  isLocalTtsSupported,
} from '@/lib/tts'
import { KOKORO_TTS_MODEL } from '@/lib/tts-spec'
import { STORY_MODEL, deleteStoryModel, getStoryModelStatus } from '@/lib/story-model'
import {
  VISION_MODEL,
  deleteVisionModel,
  downloadVisionModel,
  getVisionStatus,
  saveVisionEnabled,
  type VisionStatus,
} from '@/lib/vision'
import type { ProactiveFrequency } from '@/lib/proactive'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

async function duringModelUpdate<T>(task: () => Promise<T>): Promise<T> {
  const store = useChatStore.getState()
  await store.beginModelUpdate()
  try {
    return await task()
  } finally {
    store.endModelUpdate()
  }
}

const FREQUENCIES: { value: ProactiveFrequency; label: string }[] = [
  { value: 'realtime', label: copy.freqRealtime },
  { value: 'high', label: copy.freqHigh },
  { value: 'medium', label: copy.freqMedium },
  { value: 'low', label: copy.freqLow },
]

function ModelSectionTitle({ title, outdated }: { title: string; outdated: boolean }) {
  return (
    <h3 className="flex items-center gap-1.5 text-sm font-medium">
      {title}
      {outdated ? (
        <span
          className="size-2 shrink-0 rounded-full bg-destructive"
          aria-hidden="true"
          data-model-update-dot
        />
      ) : null}
    </h3>
  )
}

function ModelProgress({ pct, label }: { pct: number; label: string }) {
  const width = Math.max(0, Math.min(100, pct))
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={width}
      aria-valuetext={label}
      className="h-2 w-full overflow-hidden rounded-full bg-secondary"
    >
      <div
        className="h-full rounded-full bg-primary transition-[width] duration-150 motion-reduce:transition-none"
        style={{ width: `${width}%` }}
      />
    </div>
  )
}

function useOutdatedScroll(outdated: boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const target = useChatStore((s) => s.settingsTarget)
  const clear = useChatStore((s) => s.clearSettingsTarget)
  useEffect(() => {
    if (target !== 'update' || !outdated) return
    const first = document.querySelector('[data-outdated="true"]')
    if (first === ref.current) {
      ref.current?.scrollIntoView({ block: 'center' })
      clear()
    }
  }, [target, outdated, clear])
  return ref
}

function modelError(err: unknown, fallback: string): string {
  return err instanceof DOMException && err.name === 'QuotaExceededError'
    ? copy.modelStorageError
    : fallback
}


function KnowledgeSection() {
  const [states, setStates] = useState<KnowledgePackState[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [confirmId, setConfirmId] = useState<string | null>(null)

  const refresh = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      setStates(await getKnowledgePackStates())
    } catch (err) {
      console.warn('knowledge list failed', err)
      setError(copy.knowledgeError)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    let alive = true
    getKnowledgePackStates()
      .then((next) => {
        if (!alive) return
        setStates(next)
        setError(null)
        setLoading(false)
      })
      .catch((err) => {
        console.warn('knowledge list failed', err)
        if (!alive) return
        setError(copy.knowledgeError)
        setLoading(false)
      })
    return () => {
      alive = false
    }
  }, [])

  const install = async (state: KnowledgePackState) => {
    setBusyId(state.def.id)
    setProgress(0)
    setError(null)
    try {
      await installKnowledgePack(state.def, {
        onProgress: (got, total) => setProgress(total ? Math.round((got / total) * 100) : 0),
      })
      await refresh()
    } catch (err) {
      console.warn('knowledge install failed', err)
      setError(copy.knowledgeError)
    } finally {
      setBusyId(null)
    }
  }

  const toggle = async (state: KnowledgePackState) => {
    if (!state.installed) return
    try {
      await setKnowledgePackEnabled(state.def.id, !state.installed.enabled)
      await refresh()
    } catch (err) {
      console.warn('knowledge toggle failed', err)
      setError(copy.knowledgeError)
    }
  }

  const remove = async (id: string) => {
    try {
      await deleteKnowledgePack(id)
      setConfirmId(null)
      await refresh()
    } catch (err) {
      console.warn('knowledge delete failed', err)
      setError(copy.knowledgeError)
    }
  }

  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-medium">{copy.knowledgeSectionTitle}</h3>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-9 gap-1 px-2"
          disabled={loading || busyId !== null}
          onClick={() => void refresh()}
        >
          <RefreshCw className="size-3.5" aria-hidden="true" />
          {copy.knowledgeRefresh}
        </Button>
      </div>
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.knowledgeHint}</p>
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {!loading && states.length === 0 ? (
        <p className="text-xs text-muted-foreground">{copy.knowledgeEmpty}</p>
      ) : null}
      <div className="flex flex-col gap-3">
        {states.map((state) => {
          const def = state.def
          const installed = state.installed
          const busy = busyId === def.id
          const size = formatPackSize(def.bytes)
          return (
            <div key={def.id} className="flex flex-col gap-1.5 rounded-lg border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">{def.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {copy.knowledgeMeta(def.version, size)} · {def.language.toUpperCase()}
                  </p>
                </div>
                <Badge variant={installed?.enabled ? 'secondary' : 'outline'} className="h-6 px-2 font-normal">
                  {installed
                    ? installed.enabled
                      ? copy.knowledgeEnabled
                      : copy.knowledgeDisabled
                    : copy.knowledgeNotInstalled}
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{def.description}</p>
              <p className="text-[11px] leading-relaxed text-muted-foreground">
               {copy.knowledgeSource(def.source)}
              </p>
              {installed ? (
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {copy.knowledgeInstalledAt(installed.version)}
                </p>
              ) : null}
              {state.updateAvailable ? (
                <p className="text-xs text-foreground">{copy.knowledgeUpdateAvailable(def.version)}</p>
              ) : null}
              {busy ? (
                <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                  {copy.knowledgeInstalling(progress)}
                </p>
              ) : null}
              {confirmId === def.id ? (
                <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-2">
                  <p className="text-xs leading-relaxed">{copy.knowledgeDeleteConfirm(def.name)}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
                      onClick={() => void remove(def.id)}
                    >
                      {copy.knowledgeDeleteYes}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-11 px-3 sm:h-9"
                      onClick={() => setConfirmId(null)}
                    >
                      {copy.knowledgeDeleteNo}
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="flex flex-wrap gap-2">
                  {!installed || state.updateAvailable ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 gap-1.5 px-3 sm:h-9"
                      disabled={busyId !== null}
                      onClick={() => void install(state)}
                    >
                      <Download className="size-3.5" aria-hidden="true" />
                      {installed
                        ? copy.knowledgeUpdate(size)
                        : copy.knowledgeInstall(size)}
                    </Button>
                  ) : null}
                  {installed ? (
                    <>
                      <Switch
                        checked={installed.enabled}
                        disabled={busyId !== null}
                        aria-label={copy.knowledgeEnable}
                        onCheckedChange={() => void toggle(state)}
                      />
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
                        disabled={busyId !== null}
                        onClick={() => setConfirmId(def.id)}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        {copy.knowledgeDelete}
                      </Button>
                    </>
                  ) : null}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function SmallModelSection() {
  const modelCacheEpoch = useChatStore((s) => s.modelCacheEpoch)
  const [status, setStatus] = useState<SmallModelStatus | null>(null)
  const [busyAction, setBusyAction] = useState<'download' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const busy = busyAction !== null

  const refresh = useCallback(async () => {
    try {
      setStatus(await getSmallModelStatus(CALC_MODEL))
    } catch {
      setStatus(null)
    }
  }, [])

  useEffect(() => {
    let alive = true
    getSmallModelStatus(CALC_MODEL)
      .then((next) => {
        if (alive) setStatus(next)
      })
      .catch(() => {
        if (alive) setStatus(null)
      })
    return () => {
      alive = false
    }
  }, [modelCacheEpoch])

  const download = async () => {
    setBusyAction('download')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await downloadSmallModel(CALC_MODEL, {
          onProgress: (got, total) => setProgress(total ? Math.round((got / total) * 100) : 0),
        })
        await refresh()
      })
    } catch (err) {
      console.warn('small model download failed', err)
      setError(modelError(err, copy.modelDownloadError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const remove = async () => {
    setConfirmDelete(false)
    setBusyAction('delete')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteSmallModel(CALC_MODEL)
        await refresh()
      })
    } catch (err) {
      console.warn('small model delete failed', err)
      setError(modelError(err, copy.modelDeleteError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const mb = `${(CALC_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  const cached = !!status?.cached
  const outdated = !cached && !!status?.outdated
  const scrollRef = useOutdatedScroll(outdated)
  const busyLabel =
    busyAction === 'download' ? copy.smallModelDownloading(progress) : copy.modelDeleting
  return (
    <div ref={scrollRef} data-outdated={outdated} className="flex flex-col gap-2 border-t pt-4">
      <ModelSectionTitle title={copy.smallModelSectionTitle} outdated={outdated} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {copy.smallModelDesc(mb)}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant={cached ? 'secondary' : 'outline'} className="h-6 px-2 font-normal">
          {cached ? copy.smallModelCached : outdated ? copy.modelNeedsUpdate : copy.smallModelNotCached}
        </Badge>
      </div>
      {outdated ? (
        <p className="text-xs leading-relaxed text-foreground">{copy.modelUpdateHint}</p>
      ) : null}
      {busy ? (
        <>
          <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {busyLabel}
          </p>
          {busyAction === 'download' ? <ModelProgress pct={progress} label={busyLabel} /> : null}
        </>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.smallModelHint}</p>
      {confirmDelete ? (
        <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-2">
          <p className="text-xs leading-relaxed">{copy.modelDeleteConfirm}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
              disabled={busy}
              onClick={() => void remove()}
            >
              {copy.modelDeleteYes}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 px-3 sm:h-9"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              {copy.modelDeleteNo}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {!cached ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 sm:h-9"
              disabled={busy}
              onClick={() => void download()}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {outdated ? copy.modelUpdate(mb) : copy.smallModelDownload(mb)}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              {copy.smallModelDelete}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function SlowModelSection() {
  const modelCacheEpoch = useChatStore((s) => s.modelCacheEpoch)
  const [status, setStatus] = useState<SmallModelStatus | null>(null)
  const [busyAction, setBusyAction] = useState<'download' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const busy = busyAction !== null

  const refresh = useCallback(async () => {
    try {
      setStatus(await getSlowModelStatus())
    } catch {
      setStatus(null)
    }
  }, [])

  useEffect(() => {
    let alive = true
    getSlowModelStatus()
      .then((next) => {
        if (alive) setStatus(next)
      })
      .catch(() => {
        if (alive) setStatus(null)
      })
    return () => {
      alive = false
    }
  }, [modelCacheEpoch])

  const download = async () => {
    setBusyAction('download')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await downloadSlowModel({
          onProgress: (got, total) => setProgress(total ? Math.round((got / total) * 100) : 0),
        })
        await refresh()
      })
    } catch (err) {
      console.warn('slow model download failed', err)
      setError(modelError(err, copy.modelDownloadError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const remove = async () => {
    setConfirmDelete(false)
    setBusyAction('delete')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteSlowModel()
        await refresh()
      })
    } catch (err) {
      console.warn('slow model delete failed', err)
      setError(modelError(err, copy.modelDeleteError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const mb = `${(SLOW_MODEL_TOTAL_BYTES / 1e6).toFixed(0)} MB`
  const slowSupported = useChatStore((s) => s.backend === 'webgpu')
  const cached = !!status?.cached
  const outdated = slowSupported && !cached && !!status?.outdated
  const scrollRef = useOutdatedScroll(outdated)
  if (!slowSupported) return null
  const busyLabel =
    busyAction === 'download' ? copy.slowModelDownloading(progress) : copy.modelDeleting
  return (
    <div ref={scrollRef} data-outdated={outdated} className="flex flex-col gap-2 border-t pt-4">
      <ModelSectionTitle title={copy.slowModelSectionTitle} outdated={outdated} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {copy.slowModelDesc(mb)}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant={cached ? 'secondary' : 'outline'} className="h-6 px-2 font-normal">
          {cached ? copy.slowModelCached : outdated ? copy.modelNeedsUpdate : copy.slowModelNotCached}
        </Badge>
      </div>
      {outdated ? (
        <p className="text-xs leading-relaxed text-foreground">{copy.modelUpdateHint}</p>
      ) : null}
      {busy ? (
        <>
          <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {busyLabel}
          </p>
          {busyAction === 'download' ? <ModelProgress pct={progress} label={busyLabel} /> : null}
        </>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.slowModelHint}</p>
      {confirmDelete ? (
        <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-2">
          <p className="text-xs leading-relaxed">{copy.modelDeleteConfirm}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
              disabled={busy}
              onClick={() => void remove()}
            >
              {copy.modelDeleteYes}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 px-3 sm:h-9"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              {copy.modelDeleteNo}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {!cached ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 sm:h-9"
              disabled={busy}
              onClick={() => void download()}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {outdated ? copy.modelUpdate(mb) : copy.slowModelDownload(mb)}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              {copy.slowModelDelete}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function StoryModelSection() {
  const modelCacheEpoch = useChatStore((s) => s.modelCacheEpoch)
  const [status, setStatus] = useState<SmallModelStatus | null>(null)
  const [busyAction, setBusyAction] = useState<'download' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const busy = busyAction !== null

  const refresh = useCallback(async () => {
    try {
      setStatus(await getStoryModelStatus())
    } catch {
      setStatus(null)
    }
  }, [])

  useEffect(() => {
    let alive = true
    getStoryModelStatus()
      .then((next) => {
        if (alive) setStatus(next)
      })
      .catch(() => {
        if (alive) setStatus(null)
      })
    return () => {
      alive = false
    }
  }, [modelCacheEpoch])

  const download = async () => {
    setBusyAction('download')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await downloadSmallModel(STORY_MODEL, {
          onProgress: (got, total) => setProgress(total ? Math.round((got / total) * 100) : 0),
        })
        await refresh()
      })
    } catch (err) {
      console.warn('story model download failed', err)
      setError(modelError(err, copy.modelDownloadError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const remove = async () => {
    setConfirmDelete(false)
    setBusyAction('delete')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteStoryModel()
        await refresh()
      })
    } catch (err) {
      console.warn('story model delete failed', err)
      setError(modelError(err, copy.modelDeleteError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const mb = `${(STORY_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  const cached = !!status?.cached
  const outdated = !cached && !!status?.outdated
  const scrollRef = useOutdatedScroll(outdated)
  const busyLabel =
    busyAction === 'download' ? copy.storyModelDownloading(progress) : copy.modelDeleting
  return (
    <div ref={scrollRef} data-outdated={outdated} className="flex flex-col gap-2 border-t pt-4">
      <ModelSectionTitle title={copy.storyModelSectionTitle} outdated={outdated} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {copy.storyModelDesc(mb)}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant={cached ? 'secondary' : 'outline'} className="h-6 px-2 font-normal">
          {cached ? copy.storyModelCached : outdated ? copy.modelNeedsUpdate : copy.storyModelNotCached}
        </Badge>
      </div>
      {outdated ? (
        <p className="text-xs leading-relaxed text-foreground">{copy.modelUpdateHint}</p>
      ) : null}
      {busy ? (
        <>
          <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {busyLabel}
          </p>
          {busyAction === 'download' ? <ModelProgress pct={progress} label={busyLabel} /> : null}
        </>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.storyModelHint}</p>
      {confirmDelete ? (
        <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-2">
          <p className="text-xs leading-relaxed">{copy.modelDeleteConfirm}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
              disabled={busy}
              onClick={() => void remove()}
            >
              {copy.modelDeleteYes}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 px-3 sm:h-9"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              {copy.modelDeleteNo}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {!cached ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 sm:h-9"
              disabled={busy}
              onClick={() => void download()}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {outdated ? copy.modelUpdate(mb) : copy.storyModelDownload(mb)}
            </Button>
          ) : (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              {copy.storyModelDelete}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

function VisionSection() {
  const modelCacheEpoch = useChatStore((s) => s.modelCacheEpoch)
  const [status, setStatus] = useState<VisionStatus | null>(null)
  const [busyAction, setBusyAction] = useState<'download' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const busy = busyAction !== null

  const refresh = useCallback(async () => {
    try {
      setStatus(await getVisionStatus())
    } catch {
      setStatus(null)
    }
  }, [])

  useEffect(() => {
    let alive = true
    getVisionStatus()
      .then((next) => {
        if (alive) setStatus(next)
      })
      .catch(() => {
        if (alive) setStatus(null)
      })
    return () => {
      alive = false
    }
  }, [modelCacheEpoch])

  const download = async () => {
    setBusyAction('download')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await downloadVisionModel((got, total) =>
          setProgress(total ? Math.round((got / total) * 100) : 0),
        )
        await refresh()
      })
    } catch (err) {
      console.warn('vision model download failed', err)
      setError(modelError(err, copy.modelDownloadError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const remove = async () => {
    setConfirmDelete(false)
    setBusyAction('delete')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteVisionModel()
        await refresh()
      })
    } catch (err) {
      console.warn('vision model delete failed', err)
      setError(modelError(err, copy.modelDeleteError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const toggle = async () => {
    saveVisionEnabled(!(status?.enabled ?? false))
    await refresh()
  }

  const mb = `${(VISION_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  const cached = !!status?.cached
  const outdated = !cached && !!status?.outdated
  const enabled = !!status?.enabled
  const scrollRef = useOutdatedScroll(outdated)
  const busyLabel =
    busyAction === 'download' ? copy.visionDownloading(progress) : copy.modelDeleting
  return (
    <div ref={scrollRef} data-outdated={outdated} className="flex flex-col gap-2 border-t pt-4">
      <ModelSectionTitle title={copy.visionSectionTitle} outdated={outdated} />
      <p className="text-xs leading-relaxed text-muted-foreground">
        {copy.visionDesc(mb)}
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Badge variant={cached ? 'secondary' : 'outline'} className="h-6 px-2 font-normal">
          {cached ? copy.visionCached : outdated ? copy.modelNeedsUpdate : copy.visionNotCached}
        </Badge>
      </div>
      {outdated ? (
        <p className="text-xs leading-relaxed text-foreground">{copy.modelUpdateHint}</p>
      ) : null}
      {busy ? (
        <>
          <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
            {busyLabel}
          </p>
          {busyAction === 'download' ? <ModelProgress pct={progress} label={busyLabel} /> : null}
        </>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.visionHint}</p>
      {confirmDelete ? (
        <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-2">
          <p className="text-xs leading-relaxed">{copy.modelDeleteConfirm}</p>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
              disabled={busy}
              onClick={() => void remove()}
            >
              {copy.modelDeleteYes}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-11 px-3 sm:h-9"
              disabled={busy}
              onClick={() => setConfirmDelete(false)}
            >
              {copy.modelDeleteNo}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {!cached ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 sm:h-9"
              disabled={busy}
              onClick={() => void download()}
            >
              <Download className="size-3.5" aria-hidden="true" />
              {outdated ? copy.modelUpdate(mb) : copy.visionDownload(mb)}
            </Button>
          ) : (
            <>
              <div className="flex h-11 items-center gap-2 sm:h-9">
                <span className="text-xs text-muted-foreground">
                  {enabled ? copy.visionEnabled : copy.visionDisabled}
                </span>
                <Switch
                  checked={enabled}
                  disabled={busy}
                  aria-label={copy.visionEnable}
                  onCheckedChange={() => void toggle()}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
                disabled={busy}
                onClick={() => setConfirmDelete(true)}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
                {copy.visionDelete}
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  )
}

function SpeechSection() {
  const modelCacheEpoch = useChatStore((s) => s.modelCacheEpoch)
  const [unsupported] = useState(() => !isSpeechRecognitionSupported())
  const [status, setStatus] = useState<SmallModelStatus | null>(null)
  const [busyAction, setBusyAction] = useState<'download' | 'delete' | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [ttsUnsupported] = useState(() => !isLocalTtsSupported())
  const [ttsStatus, setTtsStatus] = useState<SmallModelStatus | null>(null)
  const [ttsBusyAction, setTtsBusyAction] = useState<'download' | 'delete' | null>(null)
  const [ttsConfirmDelete, setTtsConfirmDelete] = useState(false)
  const [ttsProgress, setTtsProgress] = useState(0)
  const [ttsError, setTtsError] = useState<string | null>(null)
  const autoSpeak = useChatStore((s) => s.autoSpeak)
  const setAutoSpeak = useChatStore((s) => s.setAutoSpeak)
  const busy = busyAction !== null
  const ttsBusy = ttsBusyAction !== null

  const refresh = useCallback(async () => {
    if (unsupported) return
    try {
      setStatus(await getSmallModelStatus(SPEECH_MODEL))
    } catch {
      setStatus(null)
    }
  }, [unsupported])

  const refreshTts = useCallback(async () => {
    if (ttsUnsupported) return
    try {
      setTtsStatus(await getLocalTtsStatus())
    } catch {
      setTtsStatus(null)
    }
  }, [ttsUnsupported])

  useEffect(() => {
    if (ttsUnsupported) return
    let alive = true
    getLocalTtsStatus()
      .then((next) => {
        if (alive) setTtsStatus(next)
      })
      .catch(() => {
        if (alive) setTtsStatus(null)
      })
    return () => {
      alive = false
    }
  }, [ttsUnsupported, modelCacheEpoch])

  useEffect(() => {
    if (unsupported) return
    let alive = true
    getSmallModelStatus(SPEECH_MODEL)
      .then((next) => {
        if (alive) setStatus(next)
      })
      .catch(() => {
        if (alive) setStatus(null)
      })
    return () => {
      alive = false
    }
  }, [unsupported, modelCacheEpoch])

  const download = async () => {
    setBusyAction('download')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        const installed = await installLocalSpeech((got, total) =>
          setProgress(total ? Math.round((got / total) * 100) : 0),
        )
        if (!installed) throw new Error('speech model download failed')
        await refresh()
      })
    } catch (err) {
      console.warn('speech model download failed', err)
      setError(modelError(err, copy.modelDownloadError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const remove = async () => {
    setConfirmDelete(false)
    setBusyAction('delete')
    setProgress(0)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteLocalSpeech()
        await refresh()
      })
    } catch (err) {
      console.warn('speech model delete failed', err)
      setError(modelError(err, copy.modelDeleteError))
    } finally {
      setBusyAction(null)
      setProgress(0)
    }
  }

  const downloadTts = async () => {
    setTtsBusyAction('download')
    setTtsProgress(0)
    setTtsError(null)
    try {
      await duringModelUpdate(async () => {
        const installed = await installLocalTts((got, total) =>
          setTtsProgress(total ? Math.round((got / total) * 100) : 0),
        )
        if (!installed) throw new Error('tts model download failed')
        await refreshTts()
      })
    } catch (err) {
      console.warn('tts model download failed', err)
      setTtsError(modelError(err, copy.modelDownloadError))
    } finally {
      setTtsBusyAction(null)
      setTtsProgress(0)
    }
  }

  const removeTts = async () => {
    setTtsConfirmDelete(false)
    setTtsBusyAction('delete')
    setTtsProgress(0)
    setTtsError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteLocalTts()
        await refreshTts()
      })
    } catch (err) {
      console.warn('tts model delete failed', err)
      setTtsError(modelError(err, copy.modelDeleteError))
    } finally {
      setTtsBusyAction(null)
      setTtsProgress(0)
    }
  }

  const mb = `${(SPEECH_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  const ttsMb = `${(KOKORO_TTS_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  const ttsCached = !!ttsStatus?.cached
  const cached = !!status?.cached
  const outdated = !unsupported && !cached && !!status?.outdated
  const scrollRef = useOutdatedScroll(outdated)
  const busyLabel =
    busyAction === 'download' ? copy.speechSectionDownloading(progress) : copy.modelDeleting
  return (
    <div ref={scrollRef} data-outdated={outdated} className="flex flex-col gap-2 border-t pt-4">
      <ModelSectionTitle title={copy.speechSectionTitle} outdated={outdated} />
      {unsupported ? (
        <p className="text-xs leading-relaxed text-muted-foreground">
          {copy.speechSectionUnsupported}
        </p>
      ) : (
        <>
          <p className="text-xs leading-relaxed text-muted-foreground">
            {copy.speechModelDesc(mb)}
          </p>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Badge variant={cached ? 'secondary' : 'outline'} className="h-6 px-2 font-normal">
              {cached
                ? copy.speechCached
                : outdated
                  ? copy.modelNeedsUpdate
                  : copy.speechNotCached}
            </Badge>
          </div>
          {outdated ? (
            <p className="text-xs leading-relaxed text-foreground">{copy.modelUpdateHint}</p>
          ) : null}
          {busy ? (
            <>
              <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                {busyLabel}
              </p>
              {busyAction === 'download' ? (
                <ModelProgress pct={progress} label={busyLabel} />
              ) : null}
            </>
          ) : null}
          {error ? (
            <p className="text-xs text-destructive" role="alert">
              {error}
            </p>
          ) : null}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {copy.speechSectionHint}
          </p>
          {confirmDelete ? (
            <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-2">
              <p className="text-xs leading-relaxed">{copy.modelDeleteConfirm}</p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
                  disabled={busy}
                  onClick={() => void remove()}
                >
                  {copy.modelDeleteYes}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-11 px-3 sm:h-9"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  {copy.modelDeleteNo}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {!cached ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 gap-1.5 px-3 sm:h-9"
                  disabled={busy}
                  onClick={() => void download()}
                >
                  <Download className="size-3.5" aria-hidden="true" />
                  {outdated ? copy.modelUpdate(mb) : copy.speechSectionDownload(mb)}
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  {copy.speechSectionDelete}
                </Button>
              )}
            </div>
          )}
        </>
      )}
      <div className="flex flex-col gap-2 border-t pt-3">
        <h4 className="text-sm font-medium">{copy.ttsModelTitle}</h4>
        {ttsUnsupported ? (
          <p className="text-xs leading-relaxed text-muted-foreground">{copy.ttsUnsupported}</p>
        ) : (
          <>
            <p className="text-xs leading-relaxed text-muted-foreground">
              {copy.ttsModelDesc(ttsMb)}
            </p>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Badge variant={ttsCached ? 'secondary' : 'outline'} className="h-6 px-2 font-normal">
                {ttsCached ? copy.speechCached : copy.speechNotCached}
              </Badge>
            </div>
            {ttsBusy ? (
              <>
                <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
                  {ttsBusyAction === 'download'
                    ? copy.speechSectionDownloading(ttsProgress)
                    : copy.modelDeleting}
                </p>
                {ttsBusyAction === 'download' ? (
                  <ModelProgress pct={ttsProgress} label={copy.speechSectionDownloading(ttsProgress)} />
                ) : null}
              </>
            ) : null}
            {ttsError ? (
              <p className="text-xs text-destructive" role="alert">
                {ttsError}
              </p>
            ) : null}
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.ttsSectionHint}</p>
            {ttsConfirmDelete ? (
              <div className="flex flex-col gap-2 rounded-md bg-muted/60 p-2">
                <p className="text-xs leading-relaxed">{copy.modelDeleteConfirm}</p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
                    disabled={ttsBusy}
                    onClick={() => void removeTts()}
                  >
                    {copy.modelDeleteYes}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-11 px-3 sm:h-9"
                    disabled={ttsBusy}
                    onClick={() => setTtsConfirmDelete(false)}
                  >
                    {copy.modelDeleteNo}
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-2">
                {!ttsCached ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 gap-1.5 px-3 sm:h-9"
                    disabled={ttsBusy}
                    onClick={() => void downloadTts()}
                  >
                    <Download className="size-3.5" aria-hidden="true" />
                    {copy.speechSectionDownload(ttsMb)}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
                    disabled={ttsBusy}
                    onClick={() => setTtsConfirmDelete(true)}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    {copy.speechSectionDelete}
                  </Button>
                )}
              </div>
            )}
          </>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 border-t pt-3">
        <div className="min-w-0">
          <p className="text-sm">{copy.autoSpeak}</p>
          <p className="text-xs leading-relaxed text-muted-foreground">{copy.autoSpeakHint}</p>
        </div>
        <Switch
          checked={autoSpeak}
          aria-label={copy.autoSpeak}
          onCheckedChange={setAutoSpeak}
          className="shrink-0"
        />
      </div>
    </div>
  )
}

function SettingsForm() {
  const cacheState = useChatStore((s) => s.cacheState)
  const cacheBytes = useChatStore((s) => s.cacheBytes)
  const memoryCount = useChatStore((s) => s.memoryCount)
  const proactiveEnabled = useChatStore((s) => s.proactiveEnabled)
  const proactiveFrequency = useChatStore((s) => s.proactiveFrequency)
  const thoughtEnergy = useChatStore((s) => s.thoughtEnergy)
  const notifyEnabled = useChatStore((s) => s.notifyEnabled)
  const notifyPermission = useChatStore((s) => s.notifyPermission)
  const setProactiveEnabled = useChatStore((s) => s.setProactiveEnabled)
  const setProactiveFrequency = useChatStore((s) => s.setProactiveFrequency)
  const setNotifyEnabled = useChatStore((s) => s.setNotifyEnabled)
  const debugShowInner = useChatStore((s) => s.settings.debugShowInner)
  const setSetting = useChatStore((s) => s.setSetting)
  const openAlert = useChatStore((s) => s.openAlert)
  const openMemory = useChatStore((s) => s.openMemory)
  const openInfo = useChatStore((s) => s.openInfo)
  const settingsTab = useChatStore((s) => s.settingsTab)
  const setSettingsTab = useChatStore((s) => s.setSettingsTab)
  const modelUpdatesPending = useChatStore((s) => s.modelUpdatesPending)
  const [identity, setIdentity] = useState<IdentitySettings>(() => loadIdentity())
  const tabs: Array<{ id: 'chat' | 'models' | 'about'; label: string }> = [
    { id: 'chat', label: copy.settingsTabChat },
    { id: 'models', label: copy.settingsTabModels },
    { id: 'about', label: copy.settingsTabAbout },
  ]
  const onTabKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>, index: number) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
    event.preventDefault()
    let next = index
    if (event.key === 'ArrowRight') next = (index + 1) % tabs.length
    if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length
    if (event.key === 'Home') next = 0
    if (event.key === 'End') next = tabs.length - 1
    setSettingsTab(tabs[next].id)
    document.getElementById(`settings-tab-${tabs[next].id}`)?.focus()
  }

  const updateIdentity = (patch: Partial<IdentitySettings>) => {
    setIdentity((prev) => saveIdentity({ ...prev, ...patch }))
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{copy.settingsTitle}</DialogTitle>
        <DialogDescription>{copy.settingsDesc}</DialogDescription>
      </DialogHeader>

      <div
        role="tablist"
        aria-label={copy.settingsTabLabel}
        className="sticky -top-4 z-10 -mx-4 flex flex-wrap gap-1 border-b bg-popover px-4 pb-2 pt-1"
      >
        {tabs.map((tab, index) => {
          const active = settingsTab === tab.id
          return (
            <Button
              key={tab.id}
              id={`settings-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={active}
              aria-controls={`settings-panel-${tab.id}`}
              tabIndex={active ? 0 : -1}
              variant={active ? 'secondary' : 'ghost'}
              size="sm"
              className="h-11 shrink-0 gap-1.5 px-3 text-xs sm:h-9"
              onClick={() => setSettingsTab(tab.id)}
              onKeyDown={(event) => onTabKeyDown(event, index)}
            >
              {tab.label}
              {tab.id === 'models' && modelUpdatesPending ? (
                <span
                  className="size-2 rounded-full bg-destructive"
                  aria-hidden="true"
                  data-settings-tab-update-dot
                />
              ) : null}
            </Button>
          )
        })}
      </div>

      <div
        id={`settings-panel-${settingsTab}`}
        role="tabpanel"
        aria-labelledby={`settings-tab-${settingsTab}`}
        className="flex flex-col gap-3 sm:gap-4"
      >
      {settingsTab === 'chat' ? (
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
      ) : null}

      {settingsTab === 'chat' ? (
      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-sm font-medium">{copy.proactiveSectionTitle}</h3>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm">{copy.proactiveLabel}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.proactiveHint}</p>
          </div>
          <Switch
            checked={proactiveEnabled}
            aria-label={copy.proactiveLabel}
            onCheckedChange={setProactiveEnabled}
            className="shrink-0"
          />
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
        {proactiveEnabled ? (
          <p className="text-xs leading-relaxed tabular-nums text-muted-foreground">
            {copy.proactiveEnergyNow.replace('{{energy}}', String(thoughtEnergy))}
          </p>
        ) : null}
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
          <Switch
            checked={notifyEnabled}
            disabled={notifyPermission === 'unsupported'}
            aria-label={copy.notifyLabel}
            onCheckedChange={(next) => void setNotifyEnabled(next)}
            className="shrink-0"
          />
        </div>
      </div>
      ) : null}

      {settingsTab === 'chat' ? (
      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-sm font-medium">{copy.memorySectionTitle}</h3>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge
            variant={memoryCount > 0 ? 'secondary' : 'outline'}
            className="h-6 gap-1 px-2 font-normal"
          >
            {copy.memoryCount(memoryCount)}
          </Badge>
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 sm:h-9"
              onClick={() => openMemory(true)}
            >
              <Brain className="size-4" aria-hidden="true" />
              {copy.memoryOpen}
            </Button>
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
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{copy.memoryHint}</p>
      </div>
      ) : null}

      {settingsTab === 'models' ? (
      <>
      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-sm font-medium">{copy.cacheSectionTitle}</h3>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Badge variant={cacheState === 'cached' ? 'secondary' : 'outline'} className="h-6 gap-1 px-2 font-normal">
            <Database className="size-3.5" aria-hidden="true" />
            {cacheState === 'cached'
              ? copy.cacheCached(cacheBytes > 0 ? Math.round(cacheBytes / 1e6) : APPROX_MODEL_MB)
              : copy.cacheNone}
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
      <KnowledgeSection />
      <SpeechSection />
      <SmallModelSection />
      <SlowModelSection />
      {LANG === 'zh' ? <StoryModelSection /> : null}
      <VisionSection />
      </>
      ) : null}

      {settingsTab === 'chat' ? (
      <div className="flex flex-col gap-2 border-t pt-4">
        <h3 className="text-sm font-medium">{copy.debugSectionTitle}</h3>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm">{copy.debugInnerLabel}</p>
            <p className="text-xs leading-relaxed text-muted-foreground">{copy.debugInnerHint}</p>
          </div>
          <Switch
            checked={debugShowInner}
            aria-label={copy.debugInnerLabel}
            onCheckedChange={(next) => setSetting('debugShowInner', next)}
            className="shrink-0"
          />
        </div>
      </div>
      ) : null}

      {settingsTab === 'about' ? (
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
      ) : null}
      </div>

    </>
  )
}

export function SettingsDialog() {
  const open = useChatStore((s) => s.settingsOpen)
  const openSettings = useChatStore((s) => s.openSettings)

  return (
    <Dialog open={open} onOpenChange={openSettings}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-h-[85dvh] sm:max-w-lg">
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 [scrollbar-gutter:stable]">
          <div className="flex flex-col gap-3 sm:gap-4">
            <SettingsForm />
          </div>
        </div>
        <div className="flex shrink-0 items-center justify-end border-t bg-popover px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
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
      </DialogContent>
    </Dialog>
  )
}
