import { useEffect, useState } from 'react'
import { Copy, KeyRound, Lock, ShieldCheck, Trash2, Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { LANG } from '@/lib/config'
import {
  addProjectMember,
  createProjectRecord,
  exportEncryptedBackup,
  exportPublicIdentity,
  mergeProjectRecords,
  parsePublicIdentity,
  readProjectRecord,
  removeProjectMember,
  rotateProjectKeys,
  type ProjectRecord,
  type ProjectState,
} from '@/lib/project-crypto'
import { PROJECT_COPY } from '@/lib/project-copy'
import {
  createIdentityVault,
  createProjectVault,
  deleteProjectVault,
  getActiveVault,
  getStoredVaultMode,
  importProjectStateIntoVault,
  importProjectVaultBackup,
  lockProjectVault,
  saveProjectVault,
  unlockProjectVault,
  type ActiveVault,
} from '@/lib/project-vault'

const c = PROJECT_COPY

function errorText(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err)
  if (/backup decrypt failed|invalid backup payload|unsupported backup format/i.test(message)) {
    return c.errorPrefix + c.wrongPassphrase
  }
  return c.errorPrefix + message
}

function shortId(id: string): string {
  return id.slice(0, 10)
}

function formatTime(ms: number): string {
  try {
    return new Date(ms).toLocaleString(LANG === 'zh' ? 'zh-CN' : 'en-US', {
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return String(ms)
  }
}

function CopyBlock({
  label,
  value,
  onCopy,
  copied,
}: {
  label: string
  value: string
  onCopy: () => void
  copied: boolean
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs text-muted-foreground">{label}</Label>
      <Textarea
        readOnly
        aria-label={label}
        value={value}
        rows={4}
        className="max-h-44 min-h-24 resize-y font-mono text-xs"
        onFocus={(event) => event.currentTarget.select()}
      />
      <div className="flex justify-end">
        <Button type="button" variant="outline" size="sm" className="h-11 gap-1.5 px-3 sm:h-9" onClick={onCopy}>
          <Copy className="size-3.5" aria-hidden="true" />
          {copied ? c.copied : c.copy}
        </Button>
      </div>
    </div>
  )
}

export function ProjectSection() {
  const [vault, setVaultState] = useState<ActiveVault | null>(() => getActiveVault())
  const [storedMode, setStoredMode] = useState<'identity' | 'project' | null>(() =>
    getStoredVaultMode(),
  )
  const [passphrase, setPassphrase] = useState('')
  const [projectName, setProjectName] = useState('')
  const [backupInput, setBackupInput] = useState('')
  const [publicPackage, setPublicPackage] = useState('')
  const [syncPackage, setSyncPackage] = useState('')
  const [syncInput, setSyncInput] = useState('')
  const [memberPackageInput, setMemberPackageInput] = useState('')
  const [recordInput, setRecordInput] = useState('')
  const [backupOutput, setBackupOutput] = useState('')
  const [decrypted, setDecrypted] = useState<Record<string, string | null>>({})
  const [pendingRemove, setPendingRemove] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [copied, setCopied] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    if (!vault || vault.mode !== 'project') return
    let alive = true
    const current = vault
    void Promise.all(
      current.state.records.map(async (record) => {
        try {
          const text = await readProjectRecord(current.identity, current.state, record, {
            allowHistoricalAuthor: true,
          })
          return [record.id, text] as const
        } catch {
          return [record.id, null] as const
        }
      }),
    ).then((entries) => {
      if (alive) setDecrypted(Object.fromEntries(entries))
    })
    return () => {
      alive = false
    }
  }, [vault])

  const applyVault = (next: ActiveVault) => {
    setVaultState(next)
    setStoredMode(next.mode)
    setError(null)
  }

  const run = async (task: () => Promise<void>) => {
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await task()
    } catch (err) {
      setError(errorText(err))
    } finally {
      setBusy(false)
    }
  }

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(key)
      window.setTimeout(() => setCopied((current) => (current === key ? null : current)), 1500)
    } catch {
      setCopied(null)
    }
  }

  const createProject = () =>
    run(async () => {
      if (!projectName.trim()) throw new Error(c.projectNameRequired)
      if (passphrase.length < 8) throw new Error(c.passphraseTooShort)
      const next = await createProjectVault(projectName.trim(), passphrase)
      applyVault(next)
      setProjectName('')
      setPassphrase('')
      setPublicPackage('')
      setSyncPackage('')
      setBackupOutput('')
    })

  const createIdentity = () =>
    run(async () => {
      if (passphrase.length < 8) throw new Error(c.passphraseTooShort)
      const next = await createIdentityVault(passphrase)
      applyVault(next)
      setPassphrase('')
      setPublicPackage('')
    })

  const unlock = () =>
    run(async () => {
      if (!passphrase) throw new Error(c.passphraseRequired)
      const next = await unlockProjectVault(passphrase)
      applyVault(next)
      setPassphrase('')
      setPublicPackage('')
      setSyncPackage('')
      setBackupOutput('')
    })

  const restoreBackup = () =>
    run(async () => {
      if (!passphrase) throw new Error(c.passphraseRequired)
      if (!backupInput.trim()) throw new Error(c.backupInputPlaceholder)
      const next = await importProjectVaultBackup(backupInput.trim(), passphrase)
      applyVault(next)
      setBackupInput('')
      setPassphrase('')
      setNotice(c.backupRestored)
      setPublicPackage('')
      setSyncPackage('')
      setBackupOutput('')
    })

  const lock = () => {
    lockProjectVault()
    setVaultState(null)
    setStoredMode(getStoredVaultMode())
    setPassphrase('')
    setPublicPackage('')
    setSyncPackage('')
    setSyncInput('')
    setBackupOutput('')
    setError(null)
    setNotice(null)
  }

  const deleteVault = () => {
    deleteProjectVault()
    setConfirmDelete(false)
    setVaultState(null)
    setStoredMode(null)
    setPassphrase('')
    setProjectName('')
    setBackupInput('')
    setPublicPackage('')
    setSyncPackage('')
    setSyncInput('')
    setBackupOutput('')
    setError(null)
    setNotice(null)
  }

  const generatePublicPackage = () =>
    run(async () => {
      if (!vault) return
      setPublicPackage(await exportPublicIdentity(vault.identity))
    })

  const exportSync = () =>
    run(async () => {
      if (!vault || vault.mode !== 'project') return
      setSyncPackage(JSON.stringify(vault.state))
    })

  const importSync = () =>
    run(async () => {
      if (!vault) return
      if (!syncInput.trim()) throw new Error(c.syncPlaceholder)
      let incoming: ProjectState
      try {
        incoming = JSON.parse(syncInput.trim()) as ProjectState
      } catch {
        throw new Error(c.syncPlaceholder)
      }
      const wasIdentity = vault.mode === 'identity'
      const next = await importProjectStateIntoVault(vault, incoming)
      applyVault(next)
      setSyncInput('')
      setSyncPackage('')
      setNotice(wasIdentity ? c.joinedNotice : c.syncedNotice)
    })

  const addMember = () =>
    run(async () => {
      if (!vault || vault.mode !== 'project') return
      if (!memberPackageInput.trim()) throw new Error(c.addMemberPlaceholder)
      const identity = await parsePublicIdentity(memberPackageInput.trim())
      const state = await addProjectMember(vault.identity, vault.state, identity)
      const next = await saveProjectVault(vault.identity, state, vault.passphrase)
      applyVault(next)
      setMemberPackageInput('')
      setSyncPackage('')
      setNotice(c.memberAdded)
    })

  const removeMember = (memberId: string) =>
    run(async () => {
      if (!vault || vault.mode !== 'project') return
      const state = await removeProjectMember(vault.identity, vault.state, memberId)
      const next = await saveProjectVault(vault.identity, state, vault.passphrase)
      applyVault(next)
      setPendingRemove(null)
      setSyncPackage('')
      setNotice(c.memberRemoved)
    })

  const rotateKeys = () =>
    run(async () => {
      if (!vault || vault.mode !== 'project') return
      const state = await rotateProjectKeys(vault.identity, vault.state)
      const next = await saveProjectVault(vault.identity, state, vault.passphrase)
      applyVault(next)
      setSyncPackage('')
      setNotice(c.rotated)
    })

  const addRecord = () =>
    run(async () => {
      if (!vault || vault.mode !== 'project') return
      const text = recordInput.trim()
      if (!text) return
      const record = await createProjectRecord(vault.identity, vault.state, text)
      const merged = await mergeProjectRecords(vault.identity, vault.state, [record])
      if (merged.rejected.length > 0) throw new Error(merged.rejected[0].reason)
      const next = await saveProjectVault(vault.identity, merged.state, vault.passphrase)
      applyVault(next)
      setRecordInput('')
      setNotice(c.recordAdded)
    })

  const exportBackup = () =>
    run(async () => {
      if (!vault || vault.mode !== 'project') return
      setBackupOutput(await exportEncryptedBackup(vault.identity, vault.state, vault.passphrase))
      setNotice(c.generated)
    })

  const isProject = vault?.mode === 'project'
  const isOwner = isProject && vault.identity.id === vault.state.manifest.manifest.ownerId
  const manifest = isProject ? vault.state.manifest.manifest : null
  const records: ProjectRecord[] = isProject
    ? [...vault.state.records].sort((a, b) => b.createdAt - a.createdAt)
    : []

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-1.5 text-sm font-medium">
            <ShieldCheck className="size-4" aria-hidden="true" />
            {c.sectionTitle}
          </h3>
          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{c.sectionHint}</p>
        </div>
        {vault ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-11 shrink-0 gap-1.5 px-3 sm:h-9"
            onClick={lock}
          >
            <Lock className="size-3.5" aria-hidden="true" />
            {c.lock}
          </Button>
        ) : null}
      </div>

      {error ? (
        <p className="text-xs leading-relaxed text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="text-xs leading-relaxed text-foreground" role="status" aria-live="polite">
          {notice}
        </p>
      ) : null}

      {!vault ? (
        <div className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {storedMode === 'project'
              ? c.storedProject
              : storedMode === 'identity'
                ? c.storedIdentity
                : c.emptyHint}
          </p>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="project-passphrase" className="text-xs">
              {c.passphraseLabel}
            </Label>
            <Input
              id="project-passphrase"
              type="password"
              autoComplete="new-password"
              placeholder={c.passphrasePlaceholder}
              value={passphrase}
              onChange={(event) => setPassphrase(event.target.value)}
            />
          </div>
          {storedMode ? (
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11 px-3 sm:h-9"
                disabled={busy}
                onClick={() => void unlock()}
              >
                {c.unlock}
              </Button>
            </div>
          ) : (
            <>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="project-name" className="text-xs">
                  {c.projectNameLabel}
                </Label>
                <Input
                  id="project-name"
                  placeholder={c.projectNamePlaceholder}
                  value={projectName}
                  onChange={(event) => setProjectName(event.target.value)}
                />
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 px-3 sm:h-9"
                  disabled={busy}
                  onClick={() => void createProject()}
                >
                  {c.createProject}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-11 px-3 sm:h-9"
                  disabled={busy}
                  onClick={() => void createIdentity()}
                >
                  {c.createIdentity}
                </Button>
              </div>
            </>
          )}
          <div className="flex flex-col gap-1.5 border-t pt-3">
            <Label htmlFor="project-backup-input" className="text-xs">
              {c.backupInputLabel}
            </Label>
            <Textarea
              id="project-backup-input"
              placeholder={c.backupInputPlaceholder}
              value={backupInput}
              onChange={(event) => setBackupInput(event.target.value)}
              rows={3}
              className="font-mono text-xs"
            />
            <div className="flex justify-end">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11 px-3 sm:h-9"
                disabled={busy}
                onClick={() => void restoreBackup()}
              >
                {c.importBackup}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {vault ? (
        <div className="flex flex-col gap-3 rounded-md border bg-muted/30 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs text-muted-foreground">{c.identityLabel}</p>
              <p className="font-mono text-xs [overflow-wrap:anywhere]">
                {shortId(vault.identity.id)}…
              </p>
            </div>
            {isProject && manifest ? (
              <Badge variant="secondary" className="h-6 px-2 font-normal">
                {manifest.name}
              </Badge>
            ) : (
              <Badge variant="outline" className="h-6 px-2 font-normal">
                {c.identityBadge}
              </Badge>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Label className="text-xs">{c.publicPackageTitle}</Label>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-11 px-3 sm:h-9"
                disabled={busy}
                onClick={() => void generatePublicPackage()}
              >
                {c.generatePublicPackage}
              </Button>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">{c.publicPackageHint}</p>
            {publicPackage ? (
              <CopyBlock
                label={c.publicPackageTitle}
                value={publicPackage}
                onCopy={() => void copyText('public', publicPackage)}
                copied={copied === 'public'}
              />
            ) : null}
          </div>

          {vault.mode === 'identity' ? (
            <div className="flex flex-col gap-1.5 border-t pt-3">
              <Label htmlFor="project-sync-input" className="text-xs">
                {c.syncTitle}
              </Label>
              <p className="text-xs leading-relaxed text-muted-foreground">{c.syncHint}</p>
              <Textarea
                id="project-sync-input"
                placeholder={c.syncPlaceholder}
                value={syncInput}
                onChange={(event) => setSyncInput(event.target.value)}
                rows={3}
                className="font-mono text-xs"
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-11 px-3 sm:h-9"
                  disabled={busy}
                  onClick={() => void importSync()}
                >
                  {c.importSync}
                </Button>
              </div>
            </div>
          ) : null}

          {isProject && manifest ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                <h4 className="flex items-center gap-1.5 text-xs font-medium">
                  <Users className="size-3.5" aria-hidden="true" />
                  {c.membersTitle}
                </h4>
                {isOwner ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 gap-1.5 px-3 sm:h-9"
                    disabled={busy}
                    onClick={() => void rotateKeys()}
                  >
                    <KeyRound className="size-3.5" aria-hidden="true" />
                    {c.rotateKeys}
                  </Button>
                ) : null}
              </div>
              <p className="text-xs text-muted-foreground">
                {c.membersTitle} · epoch {manifest.epoch} · {manifest.members.length}
              </p>
              <ul className="flex flex-col gap-1.5">
                {manifest.members.map((member) => (
                  <li
                    key={member.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-background/60 px-2 py-1.5"
                  >
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      <Badge variant={member.role === 'owner' ? 'secondary' : 'outline'} className="h-6 px-2 font-normal">
                        {member.role === 'owner' ? c.ownerRole : c.memberRole}
                      </Badge>
                      <span className="font-mono text-xs">{shortId(member.id)}…</span>
                      {member.id === vault.identity.id ? (
                        <Badge variant="outline" className="h-6 px-2 font-normal">
                          {c.youBadge}
                        </Badge>
                      ) : null}
                    </div>
                    {isOwner && member.role !== 'owner' ? (
                      pendingRemove === member.id ? (
                        <div className="flex flex-wrap gap-1.5">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-11 px-2 text-destructive hover:text-destructive sm:h-9"
                            disabled={busy}
                            onClick={() => void removeMember(member.id)}
                          >
                            {c.confirmRemove}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="h-11 px-2 sm:h-9"
                            disabled={busy}
                            onClick={() => setPendingRemove(null)}
                          >
                            {c.cancel}
                          </Button>
                        </div>
                      ) : (
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-11 px-2 text-destructive hover:text-destructive sm:h-9"
                          disabled={busy}
                          onClick={() => setPendingRemove(member.id)}
                        >
                          {c.removeMember}
                        </Button>
                      )
                    ) : null}
                  </li>
                ))}
              </ul>
              {isOwner ? (
                <div className="flex flex-col gap-1.5 border-t pt-3">
                  <Label htmlFor="project-member-input" className="text-xs">
                    {c.addMemberTitle}
                  </Label>
                  <Textarea
                    id="project-member-input"
                    placeholder={c.addMemberPlaceholder}
                    value={memberPackageInput}
                    onChange={(event) => setMemberPackageInput(event.target.value)}
                    rows={3}
                    className="font-mono text-xs"
                  />
                  <div className="flex justify-end">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 px-3 sm:h-9"
                      disabled={busy}
                      onClick={() => void addMember()}
                    >
                      {c.addMember}
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-xs leading-relaxed text-muted-foreground">{c.ownerOnly}</p>
              )}

              <div className="flex flex-col gap-1.5 border-t pt-3">
                <h4 className="text-xs font-medium">{c.recordTitle}</h4>
                <Label htmlFor="project-record-input" className="sr-only">
                  {c.recordPlaceholder}
                </Label>
                <Textarea
                  id="project-record-input"
                  placeholder={c.recordPlaceholder}
                  value={recordInput}
                  onChange={(event) => setRecordInput(event.target.value)}
                  rows={2}
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 px-3 sm:h-9"
                    disabled={busy || !recordInput.trim()}
                    onClick={() => void addRecord()}
                  >
                    {c.addRecord}
                  </Button>
                </div>
                {records.length === 0 ? (
                  <p className="text-xs text-muted-foreground">{c.recordsEmpty}</p>
                ) : (
                  <ul className="flex flex-col gap-2">
                    {records.map((record) => (
                      <li key={record.id} className="rounded-md bg-background/60 p-2">
                        <p className="mb-1 text-[11px] text-muted-foreground">
                          {c.recordAuthor} {shortId(record.authorId)} · {formatTime(record.createdAt)}
                        </p>
                        {decrypted[record.id] !== undefined && decrypted[record.id] !== null ? (
                          <p className="text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
                            {decrypted[record.id]}
                          </p>
                        ) : decrypted[record.id] === null ? (
                          <p className="text-xs text-muted-foreground">{c.recordUnreadable}</p>
                        ) : (
                          <p className="text-xs text-muted-foreground">…</p>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="flex flex-col gap-1.5 border-t pt-3">
                <h4 className="text-xs font-medium">{c.syncTitle}</h4>
                <p className="text-xs leading-relaxed text-muted-foreground">{c.syncHint}</p>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 px-3 sm:h-9"
                    disabled={busy}
                    onClick={() => void exportSync()}
                  >
                    {c.exportSync}
                  </Button>
                </div>
                {syncPackage ? (
                  <CopyBlock
                    label={c.syncTitle}
                    value={syncPackage}
                    onCopy={() => void copyText('sync', syncPackage)}
                    copied={copied === 'sync'}
                  />
                ) : null}
                <Label htmlFor="project-sync-import" className="text-xs">
                  {c.importSync}
                </Label>
                <Textarea
                  id="project-sync-import"
                  placeholder={c.syncPlaceholder}
                  value={syncInput}
                  onChange={(event) => setSyncInput(event.target.value)}
                  rows={2}
                  className="font-mono text-xs"
                />
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 px-3 sm:h-9"
                    disabled={busy}
                    onClick={() => void importSync()}
                  >
                    {c.importSync}
                  </Button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 border-t pt-3">
                <h4 className="text-xs font-medium">{c.backupTitle}</h4>
                <p className="text-xs leading-relaxed text-muted-foreground">{c.backupHint}</p>
                <div className="flex justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 px-3 sm:h-9"
                    disabled={busy}
                    onClick={() => void exportBackup()}
                  >
                    {c.exportBackup}
                  </Button>
                </div>
                {backupOutput ? (
                  <CopyBlock
                    label={c.backupTitle}
                    value={backupOutput}
                    onCopy={() => void copyText('backup', backupOutput)}
                    copied={copied === 'backup'}
                  />
                ) : null}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
                {confirmDelete ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
                      disabled={busy}
                      onClick={deleteVault}
                    >
                      {c.deleteConfirm}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-11 px-3 sm:h-9"
                      disabled={busy}
                      onClick={() => setConfirmDelete(false)}
                    >
                      {c.cancel}
                    </Button>
                  </div>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
                    disabled={busy}
                    onClick={() => setConfirmDelete(true)}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    {c.deleteVault}
                  </Button>
                )}
              </div>
            </>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
              {confirmDelete ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-11 px-3 text-destructive hover:text-destructive sm:h-9"
                    disabled={busy}
                    onClick={deleteVault}
                  >
                    {c.deleteConfirm}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-11 px-3 sm:h-9"
                    disabled={busy}
                    onClick={() => setConfirmDelete(false)}
                  >
                    {c.cancel}
                  </Button>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-11 gap-1.5 px-3 text-destructive hover:text-destructive sm:h-9"
                  disabled={busy}
                  onClick={() => setConfirmDelete(true)}
                >
                  <Trash2 className="size-3.5" aria-hidden="true" />
                  {c.deleteVault}
                </Button>
              )}
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
