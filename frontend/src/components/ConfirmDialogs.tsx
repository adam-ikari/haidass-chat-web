import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { STORY_MODEL } from '@/lib/story-model'
import { APPROX_MODEL_MB } from '@/lib/config'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function ConfirmDialogs() {
  const alert = useChatStore((s) => s.alert)
  const openAlert = useChatStore((s) => s.openAlert)
  const confirmNewChat = useChatStore((s) => s.confirmNewChat)
  const clearCache = useChatStore((s) => s.clearCache)
  const clearMemory = useChatStore((s) => s.clearMemory)
  const cacheBytes = useChatStore((s) => s.cacheBytes)
  const confirmStoryDownload = useChatStore((s) => s.confirmStoryDownload)
  const cancelStoryDownload = useChatStore((s) => s.cancelStoryDownload)
  const storyMb = `${(STORY_MODEL.totalBytes / 1e6).toFixed(0)} MB`

  return (
    <>
      <AlertDialog
        open={alert === 'newChat'}
        onOpenChange={(open) => {
          if (!open) openAlert(null)
        }}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.newChatTitle}</AlertDialogTitle>
            <AlertDialogDescription>{copy.newChatDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 sm:min-h-0" onClick={() => openAlert(null)}>
              {copy.newChatKeep}
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 sm:min-h-0"
              onClick={() => void confirmNewChat()}
            >
              {copy.newChatConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={alert === 'clearMemory'}
        onOpenChange={(open) => {
          if (!open) openAlert(null)
        }}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.clearMemoryTitle}</AlertDialogTitle>
            <AlertDialogDescription>{copy.clearMemoryDesc}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 sm:min-h-0" onClick={() => openAlert(null)}>
              {copy.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              className="min-h-11 sm:min-h-0"
              onClick={() => clearMemory()}
            >
              {copy.clearMemoryConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={alert === 'clearCache'}
        onOpenChange={(open) => {
          if (!open) openAlert(null)
        }}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.clearCacheTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {copy.clearCacheDesc(cacheBytes > 0 ? Math.round(cacheBytes / 1e6) : APPROX_MODEL_MB)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="min-h-11 sm:min-h-0" onClick={() => openAlert(null)}>
              {copy.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              className="min-h-11 sm:min-h-0"
              onClick={() => void clearCache()}
            >
              {copy.clearCacheConfirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={alert === 'storyDownload'}
        onOpenChange={(open) => {
          if (!open) cancelStoryDownload()
        }}
      >
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogTitle>{copy.storyModelSectionTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {copy.storyModelDownloadConfirm(storyMb)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel
              className="min-h-11 sm:min-h-0"
              onClick={() => cancelStoryDownload()}
            >
              {copy.cancel}
            </AlertDialogCancel>
            <AlertDialogAction
              className="min-h-11 sm:min-h-0"
              onClick={() => confirmStoryDownload()}
            >
              {copy.storyModelDownload(storyMb)}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
