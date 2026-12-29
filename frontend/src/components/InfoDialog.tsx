import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { LANG } from '@/lib/config'
import { COPY } from '@/lib/i18n'
import { LEGAL_DOCS } from '@/lib/legal'
import { useChatStore } from '@/store/useChatStore'

const copy = COPY[LANG]

export function InfoDialog() {
  const infoDoc = useChatStore((s) => s.infoDoc)
  const openInfo = useChatStore((s) => s.openInfo)
  const doc = infoDoc ? LEGAL_DOCS[LANG][infoDoc] : null

  return (
    <Dialog
      open={doc !== null}
      onOpenChange={(open) => {
        if (!open) openInfo(null)
      }}
    >
      {doc ? (
        <DialogContent className="max-h-[calc(100dvh-2rem)] gap-3 overflow-y-auto overscroll-contain sm:max-h-[85dvh] sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{doc.title}</DialogTitle>
            <DialogDescription>{doc.updated}</DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-4 text-sm leading-relaxed">
            <p className="text-muted-foreground">{doc.intro}</p>
            {doc.sections.map((section) => (
              <section key={section.heading} className="flex flex-col gap-2">
                <h3 className="font-medium text-foreground">{section.heading}</h3>
                {section.paragraphs?.map((p) => (
                  <p key={p} className="text-muted-foreground">
                    {p}
                  </p>
                ))}
                {section.bullets ? (
                  <ul className="flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground marker:text-muted-foreground/70">
                    {section.bullets.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ))}
          </div>

          <div className="sticky bottom-0 -mx-4 -mb-4 mt-1 flex items-center justify-end border-t bg-popover px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-11 px-4 sm:h-9"
              onClick={() => openInfo(null)}
            >
              {copy.close}
            </Button>
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  )
}
