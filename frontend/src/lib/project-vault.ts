import {
  createProject,
  exportEncryptedBackup,
  exportIdentityBackup,
  generateMemberIdentity,
  importProjectState,
  restoreEncryptedBackup,
  restoreIdentityBackup,
  type LocalIdentity,
  type ProjectState,
} from './project-crypto'

const VAULT_KEY = 'hd-trust-vault-v1'

type VaultMode = 'identity' | 'project'

interface StoredVault {
  version: 1
  mode: VaultMode
  backup: string
}

export type ActiveVault =
  | {
      mode: 'identity'
      identity: LocalIdentity
      passphrase: string
    }
  | {
      mode: 'project'
      identity: LocalIdentity
      state: ProjectState
      passphrase: string
    }

let activeVault: ActiveVault | null = null

function readStoredVault(): StoredVault | null {
  try {
    const raw = localStorage.getItem(VAULT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as StoredVault
    if (parsed.version !== 1 || !parsed.backup) return null
    if (parsed.mode !== 'identity' && parsed.mode !== 'project') return null
    return parsed
  } catch {
    return null
  }
}

function writeStoredVault(mode: VaultMode, backup: string): void {
  const payload: StoredVault = { version: 1, mode, backup }
  localStorage.setItem(VAULT_KEY, JSON.stringify(payload))
}

export function getActiveVault(): ActiveVault | null {
  return activeVault
}

export function getStoredVaultMode(): VaultMode | null {
  return readStoredVault()?.mode ?? null
}

export function lockProjectVault(): void {
  activeVault = null
}

export function deleteProjectVault(): void {
  activeVault = null
  localStorage.removeItem(VAULT_KEY)
}

export async function createProjectVault(
  projectName: string,
  passphrase: string,
): Promise<ActiveVault> {
  if (passphrase.length < 8) throw new Error('passphrase too short')
  const identity = await generateMemberIdentity()
  const state = await createProject(identity, projectName)
  const backup = await exportEncryptedBackup(identity, state, passphrase)
  writeStoredVault('project', backup)
  activeVault = { mode: 'project', identity, state, passphrase }
  return activeVault
}

export async function createIdentityVault(passphrase: string): Promise<ActiveVault> {
  if (passphrase.length < 8) throw new Error('passphrase too short')
  const identity = await generateMemberIdentity()
  const backup = await exportIdentityBackup(identity, passphrase)
  writeStoredVault('identity', backup)
  activeVault = { mode: 'identity', identity, passphrase }
  return activeVault
}

export async function unlockProjectVault(passphrase: string): Promise<ActiveVault> {
  const stored = readStoredVault()
  if (!stored) throw new Error('no local vault')
  if (stored.mode === 'identity') {
    const identity = await restoreIdentityBackup(stored.backup, passphrase)
    activeVault = { mode: 'identity', identity, passphrase }
    return activeVault
  }
  const restored = await restoreEncryptedBackup(stored.backup, passphrase)
  activeVault = { mode: 'project', ...restored, passphrase }
  return activeVault
}

export async function saveProjectVault(
  identity: LocalIdentity,
  state: ProjectState,
  passphrase: string,
): Promise<ActiveVault> {
  const backup = await exportEncryptedBackup(identity, state, passphrase)
  writeStoredVault('project', backup)
  activeVault = { mode: 'project', identity, state, passphrase }
  return activeVault
}

export async function importProjectVaultBackup(
  backup: string,
  passphrase: string,
): Promise<ActiveVault> {
  const restored = await restoreEncryptedBackup(backup, passphrase)
  return saveProjectVault(restored.identity, restored.state, passphrase)
}

export async function importProjectStateIntoVault(
  vault: ActiveVault,
  incoming: ProjectState,
): Promise<ActiveVault> {
  if (vault.mode === 'identity') {
    const state = await importProjectState(vault.identity, incoming)
    return saveProjectVault(vault.identity, state, vault.passphrase)
  }
  const state = await importProjectState(vault.identity, incoming, vault.state)
  return saveProjectVault(vault.identity, state, vault.passphrase)
}
