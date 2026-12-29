import { useCallback, useEffect, useState } from 'react'
import { Database, Download, RefreshCw, Trash2 } from 'lucide-react'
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
import { SLOW_MODEL, deleteSlowModel, downloadSlowModel, getSlowModelStatus } from '@/lib/slow-model'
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
  { value: 'high', label: copy.freqHigh },
  { value: 'medium', label: copy.freqMedium },
  { value: 'low', label: copy.freqLow },
]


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
                {copy.knowledgeSource(def.source, def.license)}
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
                      <Button
                        type="button"
                        variant={installed.enabled ? 'secondary' : 'outline'}
                        size="sm"
                        className="h-11 px-3 sm:h-9"
                        disabled={busyId !== null}
                        aria-pressed={installed.enabled}
                        onClick={() => void toggle(state)}
                      >
                        {installed.enabled ? copy.knowledgeDisable : copy.knowledgeEnable}
                      </Button>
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
  const [status, setStatus] = useState<SmallModelStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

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
  }, [])

  const download = async () => {
    setBusy(true)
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
      setError(err instanceof DOMException && err.name === 'QuotaExceededError' ? copy.modelStorageError : copy.modelDownloadError)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteSmallModel(CALC_MODEL)
        await refresh()
      })
    } catch (err) {
      console.warn('small model delete failed', err)
      setError(err instanceof DOMException && err.name === 'QuotaExceededError' ? copy.modelStorageError : copy.modelDownloadError)
    } finally {
      setBusy(false)
    }
  }

  const mb = `${(CALC_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  const cached = !!status?.cached
  const outdated = !cached && !!status?.outdated
  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <h3 className="text-sm font-medium">{copy.smallModelSectionTitle}</h3>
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
        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
          {copy.smallModelDownloading(progress)}
        </p>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.smallModelHint}</p>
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
            onClick={() => void remove()}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            {copy.smallModelDelete}
          </Button>
        )}
      </div>
    </div>
  )
}

function SlowModelSection() {
  const [status, setStatus] = useState<SmallModelStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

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
  }, [])

  const download = async () => {
    setBusy(true)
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
      setError(err instanceof DOMException && err.name === 'QuotaExceededError' ? copy.modelStorageError : copy.modelDownloadError)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteSlowModel()
        await refresh()
      })
    } catch (err) {
      console.warn('slow model delete failed', err)
      setError(err instanceof DOMException && err.name === 'QuotaExceededError' ? copy.modelStorageError : copy.modelDownloadError)
    } finally {
      setBusy(false)
    }
  }

  const mb = `${(SLOW_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  const cached = !!status?.cached
  const outdated = !cached && !!status?.outdated
  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <h3 className="text-sm font-medium">{copy.slowModelSectionTitle}</h3>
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
        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
          {copy.slowModelDownloading(progress)}
        </p>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.slowModelHint}</p>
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
            onClick={() => void remove()}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            {copy.slowModelDelete}
          </Button>
        )}
      </div>
    </div>
  )
}

function StoryModelSection() {
  const [status, setStatus] = useState<SmallModelStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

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
  }, [])

  const download = async () => {
    setBusy(true)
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
      setError(err instanceof DOMException && err.name === 'QuotaExceededError' ? copy.modelStorageError : copy.modelDownloadError)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteStoryModel()
        await refresh()
      })
    } catch (err) {
      console.warn('story model delete failed', err)
      setError(err instanceof DOMException && err.name === 'QuotaExceededError' ? copy.modelStorageError : copy.modelDownloadError)
    } finally {
      setBusy(false)
    }
  }

  const mb = `${(STORY_MODEL.totalBytes / 1e6).toFixed(0)} MB`
  const cached = !!status?.cached
  const outdated = !cached && !!status?.outdated
  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <h3 className="text-sm font-medium">{copy.storyModelSectionTitle}</h3>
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
        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
          {copy.storyModelDownloading(progress)}
        </p>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.storyModelHint}</p>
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
            onClick={() => void remove()}
          >
            <Trash2 className="size-3.5" aria-hidden="true" />
            {copy.storyModelDelete}
          </Button>
        )}
      </div>
    </div>
  )
}

function VisionSection() {
  const [status, setStatus] = useState<VisionStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [progress, setProgress] = useState(0)
  const [error, setError] = useState<string | null>(null)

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
  }, [])

  const download = async () => {
    setBusy(true)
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
      setError(err instanceof DOMException && err.name === 'QuotaExceededError' ? copy.modelStorageError : copy.modelDownloadError)
    } finally {
      setBusy(false)
    }
  }

  const remove = async () => {
    setBusy(true)
    setError(null)
    try {
      await duringModelUpdate(async () => {
        await deleteVisionModel()
        await refresh()
      })
    } catch (err) {
      console.warn('vision model delete failed', err)
      setError(err instanceof DOMException && err.name === 'QuotaExceededError' ? copy.modelStorageError : copy.modelDownloadError)
    } finally {
      setBusy(false)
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
  return (
    <div className="flex flex-col gap-2 border-t pt-4">
      <h3 className="text-sm font-medium">{copy.visionSectionTitle}</h3>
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
        <p className="text-xs text-muted-foreground" role="status" aria-live="polite">
          {copy.visionDownloading(progress)}
        </p>
      ) : null}
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <p className="text-xs leading-relaxed text-muted-foreground">{copy.visionHint}</p>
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
            <Button
              type="button"
              variant={enabled ? 'secondary' : 'outline'}
              size="sm"
              className="h-11 px-3 sm:h-9"
              disabled={busy}
              aria-pressed={enabled}
              onClick={() => void toggle()}
            >
              {enabled ? copy.visionDisable : copy.visionEnable}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
              disabled={busy}
              onClick={() => void remove()}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              {copy.visionDelete}
            </Button>
          </>
        )}
      </div>
    </div>
  )
}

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

      <KnowledgeSection />
      <SmallModelSection />
      <SlowModelSection />
      {LANG === 'zh' ? <StoryModelSection /> : null}
      <VisionSection />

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
