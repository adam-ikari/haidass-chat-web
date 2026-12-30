/**
 * Local-first trusted project primitives.
 *
 * Pure Web Crypto (no network I/O): project owner and member whitelist,
 * signed manifest history, ECDH-wrapped epoch keys with rotation, signed
 * end-to-end encrypted records, offline merge/replay checks and encrypted
 * backups. Browser and Node 24 share the same implementation.
 */

const PROJECT_VERSION = 1
const KEY_VERSION = 'w1'
const BACKUP_VERSION = 1
const BACKUP_ITERATIONS = 210_000
const BACKUP_AAD = 'small-talk-project-backup-v1'
const IDENTITY_BACKUP_AAD = 'small-talk-project-identity-v1'
const MEMBER_PACKAGE_KIND = 'small-talk-project-member'
const encoder = new TextEncoder()
const decoder = new TextDecoder()

export type MemberRole = 'owner' | 'member'

export interface PublicIdentity {
  signingKey: JsonWebKey
  agreementKey: JsonWebKey
}

export interface LocalIdentity extends PublicIdentity {
  id: string
  signingPrivateKey: JsonWebKey
  agreementPrivateKey: JsonWebKey
}

export interface ProjectMember extends PublicIdentity {
  id: string
  role: MemberRole
  addedAt: number
}

export interface ProjectManifest {
  version: typeof PROJECT_VERSION
  projectId: string
  name: string
  ownerId: string
  epoch: number
  epochKeyHash: string
  previousManifestHash?: string
  createdAt: number
  updatedAt: number
  members: ProjectMember[]
}

export interface SignedManifest {
  manifest: ProjectManifest
  manifestHash: string
  signature: string
}

export interface ProjectEpoch {
  epoch: number
  wrappedKeys: Record<string, string>
}

export interface ProjectRecord {
  version: typeof PROJECT_VERSION
  id: string
  projectId: string
  epoch: number
  manifestHash: string
  authorId: string
  createdAt: number
  iv: string
  ciphertext: string
  signature: string
}

export interface ProjectState {
  manifest: SignedManifest
  manifests: SignedManifest[]
  epochs: ProjectEpoch[]
  records: ProjectRecord[]
}

export interface MergeResult {
  state: ProjectState
  added: ProjectRecord[]
  rejected: Array<{ id: string; reason: string }>
}

export interface BackupEnvelope {
  version: typeof BACKUP_VERSION
  kdf: {
    name: 'PBKDF2'
    hash: 'SHA-256'
    iterations: number
    salt: string
  }
  cipher: {
    name: 'AES-GCM'
    iv: string
  }
  ciphertext: string
}

function subtle(): SubtleCrypto {
  if (!globalThis.crypto?.subtle) throw new Error('Web Crypto unavailable')
  return globalThis.crypto.subtle
}

function canonicalJson(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return JSON.stringify(value)
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>
    const keys = Object.keys(obj)
      .filter((key) => obj[key] !== undefined)
      .sort()
    return `{${keys.map((key) => `${JSON.stringify(key)}:${canonicalJson(obj[key])}`).join(',')}}`
  }
  throw new Error('unsupported value in canonical JSON')
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  }
  return btoa(binary)
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function bytesToHex(bytes: Uint8Array): string {
  let out = ''
  for (const byte of bytes) out += byte.toString(16).padStart(2, '0')
  return out
}

function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length)
  globalThis.crypto.getRandomValues(bytes)
  return bytes
}

async function sha256(value: string | Uint8Array): Promise<Uint8Array> {
  const bytes = typeof value === 'string' ? encoder.encode(value) : value
  return new Uint8Array(await subtle().digest('SHA-256', bytes as BufferSource))
}

async function sha256Hex(value: string | Uint8Array): Promise<string> {
  return bytesToHex(await sha256(value))
}

function publicJwk(jwk: JsonWebKey): JsonWebKey {
  if (jwk.kty !== 'EC' || jwk.crv !== 'P-256' || !jwk.x || !jwk.y) {
    throw new Error('expected EC P-256 JWK')
  }
  return { kty: 'EC', crv: 'P-256', x: jwk.x, y: jwk.y }
}

function hasPrivatePart(jwk: JsonWebKey): boolean {
  return typeof jwk.d === 'string'
}

async function importSigningKey(jwk: JsonWebKey, isPrivate: boolean): Promise<CryptoKey> {
  return subtle().importKey(
    'jwk',
    jwk,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    [isPrivate ? 'sign' : 'verify'],
  )
}

async function importAgreementKey(jwk: JsonWebKey, isPrivate: boolean): Promise<CryptoKey> {
  return subtle().importKey(
    'jwk',
    jwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    isPrivate ? ['deriveKey'] : [],
  )
}

async function signText(privateKey: JsonWebKey, text: string): Promise<string> {
  const key = await importSigningKey(privateKey, true)
  const signature = await subtle().sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    key,
    encoder.encode(text),
  )
  return bytesToBase64(new Uint8Array(signature))
}

async function verifyText(publicKey: JsonWebKey, text: string, signature: string): Promise<boolean> {
  try {
    const key = await importSigningKey(publicKey, false)
    return await subtle().verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      base64ToBytes(signature) as BufferSource,
      encoder.encode(text),
    )
  } catch {
    return false
  }
}

export async function memberIdFromPublicKey(signingKey: JsonWebKey): Promise<string> {
  return sha256Hex(canonicalJson(publicJwk(signingKey)))
}

export async function generateMemberIdentity(): Promise<LocalIdentity> {
  const signing = (await subtle().generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair
  const agreement = (await subtle().generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey'],
  )) as CryptoKeyPair
  const signingKey = publicJwk(await subtle().exportKey('jwk', signing.publicKey))
  const agreementKey = publicJwk(await subtle().exportKey('jwk', agreement.publicKey))
  const id = await memberIdFromPublicKey(signingKey)
  return {
    id,
    signingKey,
    signingPrivateKey: await subtle().exportKey('jwk', signing.privateKey),
    agreementKey,
    agreementPrivateKey: await subtle().exportKey('jwk', agreement.privateKey),
  }
}

export async function publicIdentityOf(identity: PublicIdentity): Promise<PublicIdentity> {
  return {
    signingKey: publicJwk(identity.signingKey),
    agreementKey: publicJwk(identity.agreementKey),
  }
}

export async function memberFromIdentity(
  identity: PublicIdentity,
  role: MemberRole,
  addedAt = Date.now(),
): Promise<ProjectMember> {
  const publicKeys = await publicIdentityOf(identity)
  return {
    id: await memberIdFromPublicKey(publicKeys.signingKey),
    role,
    ...publicKeys,
    addedAt,
  }
}

async function verifyLocalIdentity(identity: LocalIdentity): Promise<void> {
  if (!identity || typeof identity.id !== 'string') throw new Error('invalid identity')
  if (!hasPrivatePart(identity.signingPrivateKey) || !hasPrivatePart(identity.agreementPrivateKey)) {
    throw new Error('identity private keys missing')
  }
  if (
    canonicalJson(publicJwk(identity.signingPrivateKey)) !== canonicalJson(publicJwk(identity.signingKey)) ||
    canonicalJson(publicJwk(identity.agreementPrivateKey)) !== canonicalJson(publicJwk(identity.agreementKey))
  ) {
    throw new Error('identity key mismatch')
  }
  if ((await memberIdFromPublicKey(identity.signingKey)) !== identity.id) {
    throw new Error('identity id mismatch')
  }
}

export async function exportPublicIdentity(identity: PublicIdentity): Promise<string> {
  const publicKeys = await publicIdentityOf(identity)
  return JSON.stringify({
    kind: MEMBER_PACKAGE_KIND,
    version: PROJECT_VERSION,
    id: await memberIdFromPublicKey(publicKeys.signingKey),
    signingKey: publicKeys.signingKey,
    agreementKey: publicKeys.agreementKey,
  })
}

export async function parsePublicIdentity(input: string): Promise<PublicIdentity> {
  let parsed: {
    kind?: unknown
    version?: unknown
    id?: unknown
    signingKey?: JsonWebKey
    agreementKey?: JsonWebKey
  }
  try {
    parsed = JSON.parse(input) as typeof parsed
  } catch {
    throw new Error('invalid member package')
  }
  if (parsed.kind !== MEMBER_PACKAGE_KIND || parsed.version !== PROJECT_VERSION) {
    throw new Error('unsupported member package')
  }
  if (!parsed.signingKey || !parsed.agreementKey) throw new Error('member package keys missing')
  if (hasPrivatePart(parsed.signingKey) || hasPrivatePart(parsed.agreementKey)) {
    throw new Error('member package contains private key material')
  }
  const signingKey = publicJwk(parsed.signingKey)
  const agreementKey = publicJwk(parsed.agreementKey)
  const id = await memberIdFromPublicKey(signingKey)
  if (parsed.id !== id) throw new Error('member package id mismatch')
  return { signingKey, agreementKey }
}

async function verifyMember(member: ProjectMember): Promise<void> {
  if (!member || typeof member.id !== 'string' || !/^[0-9a-f]{64}$/.test(member.id)) {
    throw new Error('invalid member id')
  }
  if (member.role !== 'owner' && member.role !== 'member') throw new Error('invalid member role')
  if (hasPrivatePart(member.signingKey) || hasPrivatePart(member.agreementKey)) {
    throw new Error('member contains private key material')
  }
  if (await memberIdFromPublicKey(member.signingKey) !== member.id) {
    throw new Error('member signing key does not match id')
  }
}

async function hashManifest(manifest: ProjectManifest): Promise<string> {
  return sha256Hex(canonicalJson(manifest))
}

async function signManifest(manifest: ProjectManifest, owner: LocalIdentity): Promise<SignedManifest> {
  if (owner.id !== manifest.ownerId) throw new Error('only the project owner can sign manifests')
  const manifestHash = await hashManifest(manifest)
  return {
    manifest,
    manifestHash,
    signature: await signText(owner.signingPrivateKey, manifestHash),
  }
}

export async function verifySignedManifest(signed: SignedManifest): Promise<ProjectManifest> {
  if (!signed || signed.manifest?.version !== PROJECT_VERSION) throw new Error('unsupported manifest')
  if (!/^[0-9a-f]{64}$/.test(signed.manifestHash)) throw new Error('invalid manifest hash')
  if (await hashManifest(signed.manifest) !== signed.manifestHash) throw new Error('manifest hash mismatch')
  const manifest = signed.manifest
  if (!manifest.projectId || !manifest.name) throw new Error('invalid manifest metadata')
  if (!Number.isInteger(manifest.epoch) || manifest.epoch < 1) throw new Error('invalid manifest epoch')
  if (!/^[0-9a-f]{64}$/.test(manifest.epochKeyHash)) throw new Error('invalid epoch key hash')
  if (!Array.isArray(manifest.members) || manifest.members.length === 0) throw new Error('empty whitelist')
  const ids = new Set<string>()
  for (const member of manifest.members) {
    await verifyMember(member)
    if (ids.has(member.id)) throw new Error('duplicate member id')
    ids.add(member.id)
  }
  const owners = manifest.members.filter((member) => member.role === 'owner')
  if (owners.length !== 1 || owners[0].id !== manifest.ownerId) throw new Error('invalid project owner')
  if (!(await verifyText(owners[0].signingKey, signed.manifestHash, signed.signature))) {
    throw new Error('manifest signature invalid')
  }
  return manifest
}

export async function verifyManifestHistory(manifests: SignedManifest[]): Promise<SignedManifest> {
  if (!Array.isArray(manifests) || manifests.length === 0) throw new Error('empty manifest history')
  let previous: ProjectManifest | null = null
  let previousHash: string | null = null
  for (const signed of manifests) {
    const current = await verifySignedManifest(signed)
    if (previous) {
      const prev = previous
      if (current.projectId !== prev.projectId) throw new Error('project id changed')
      if (current.ownerId !== prev.ownerId) throw new Error('owner changed')
      if (current.epoch !== prev.epoch + 1) throw new Error('manifest epoch gap')
      if (current.previousManifestHash !== previousHash) throw new Error('manifest chain broken')
      const prevOwner = prev.members.find((member) => member.id === prev.ownerId)
      const currOwner = current.members.find((member) => member.id === current.ownerId)
      if (
        !prevOwner ||
        !currOwner ||
        canonicalJson(prevOwner.signingKey) !== canonicalJson(currOwner.signingKey) ||
        canonicalJson(prevOwner.agreementKey) !== canonicalJson(currOwner.agreementKey)
      ) {
        throw new Error('owner keys changed')
      }
    } else if (current.epoch !== 1 || current.previousManifestHash) {
      throw new Error('manifest history must start at epoch 1')
    }
    previous = current
    previousHash = signed.manifestHash
  }
  return manifests[manifests.length - 1]
}

function wrapKeyAad(projectId: string, epoch: number, recipientId: string): Uint8Array {
  return encoder.encode(`v1:wrap:${projectId}:${epoch}:${recipientId}`)
}

async function deriveWrapKey(
  privateAgreementKey: JsonWebKey,
  publicAgreementKey: JsonWebKey,
): Promise<CryptoKey> {
  const privateKey = await importAgreementKey(privateAgreementKey, true)
  const publicKey = await importAgreementKey(publicAgreementKey, false)
  return subtle().deriveKey(
    { name: 'ECDH', public: publicKey },
    privateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function wrapEpochKeyFor(
  owner: LocalIdentity,
  manifest: ProjectManifest,
  epochKey: Uint8Array,
  recipient: ProjectMember,
): Promise<string> {
  const wrapKey = await deriveWrapKey(owner.agreementPrivateKey, recipient.agreementKey)
  const iv = randomBytes(12)
  const ciphertext = await subtle().encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: wrapKeyAad(manifest.projectId, manifest.epoch, recipient.id) as BufferSource,
    },
    wrapKey,
    epochKey as BufferSource,
  )
  return `${KEY_VERSION}.${bytesToBase64(iv)}.${bytesToBase64(new Uint8Array(ciphertext))}`
}

async function unwrapEpochKeyFor(
  identity: LocalIdentity,
  manifest: ProjectManifest,
  epoch: ProjectEpoch,
): Promise<Uint8Array | null> {
  const wrapped = epoch.wrappedKeys?.[identity.id]
  if (!wrapped) return null
  const parts = wrapped.split('.')
  if (parts.length !== 3 || parts[0] !== KEY_VERSION) throw new Error('invalid wrapped key')
  const owner = manifest.members.find((member) => member.id === manifest.ownerId)
  if (!owner) throw new Error('owner missing in manifest')
  const wrapKey = await deriveWrapKey(identity.agreementPrivateKey, owner.agreementKey)
  const plaintext = await subtle().decrypt(
    {
      name: 'AES-GCM',
      iv: base64ToBytes(parts[1]) as BufferSource,
      additionalData: wrapKeyAad(manifest.projectId, epoch.epoch, identity.id) as BufferSource,
    },
    wrapKey,
    base64ToBytes(parts[2]) as BufferSource,
  )
  const key = new Uint8Array(plaintext)
  if (key.length !== 32) throw new Error('invalid epoch key length')
  const manifestForEpoch = manifest.epoch === epoch.epoch
    ? manifest
    : null
  if (manifestForEpoch && (await sha256Hex(key)) !== manifestForEpoch.epochKeyHash) {
    throw new Error('epoch key hash mismatch')
  }
  return key
}

export async function unlockEpochKeys(
  identity: LocalIdentity,
  state: ProjectState,
): Promise<Map<number, Uint8Array>> {
  await verifyManifestHistory(state.manifests)
  const keys = new Map<number, Uint8Array>()
  for (const epoch of state.epochs) {
    if (!epoch.wrappedKeys?.[identity.id]) continue
    const manifest = state.manifests.find((signed) => signed.manifest.epoch === epoch.epoch)
    if (!manifest) continue
    const key = await unwrapEpochKeyFor(identity, manifest.manifest, epoch)
    if (key && (await sha256Hex(key)) !== manifest.manifest.epochKeyHash) {
      throw new Error('epoch key hash mismatch')
    }
    if (key) keys.set(epoch.epoch, key)
  }
  return keys
}

export async function createProject(
  owner: LocalIdentity,
  name: string,
  now = Date.now(),
): Promise<ProjectState> {
  const trimmed = name.trim()
  if (!trimmed) throw new Error('project name required')
  const ownerMember = await memberFromIdentity(owner, 'owner', now)
  const epochKey = randomBytes(32)
  const manifest: ProjectManifest = {
    version: PROJECT_VERSION,
    projectId: bytesToHex(randomBytes(16)),
    name: trimmed,
    ownerId: owner.id,
    epoch: 1,
    epochKeyHash: await sha256Hex(epochKey),
    createdAt: now,
    updatedAt: now,
    members: [ownerMember],
  }
  const wrapped = await wrapEpochKeyFor(owner, manifest, epochKey, ownerMember)
  const signed = await signManifest(manifest, owner)
  return {
    manifest: signed,
    manifests: [signed],
    epochs: [{ epoch: 1, wrappedKeys: { [owner.id]: wrapped } }],
    records: [],
  }
}

async function advanceProjectEpoch(
  owner: LocalIdentity,
  state: ProjectState,
  members: ProjectMember[],
  now: number,
): Promise<ProjectState> {
  const current = await verifySignedManifest(state.manifest)
  if (current.ownerId !== owner.id) throw new Error('only the project owner can change membership or keys')
  if ((await verifyManifestHistory(state.manifests)).manifestHash !== state.manifest.manifestHash) {
    throw new Error('manifest history does not match current manifest')
  }
  if (members.length === 0 || members.filter((member) => member.role === 'owner').length !== 1) {
    throw new Error('exactly one owner is required')
  }
  const epochKey = randomBytes(32)
  const manifest: ProjectManifest = {
    version: PROJECT_VERSION,
    projectId: current.projectId,
    name: current.name,
    ownerId: current.ownerId,
    epoch: current.epoch + 1,
    epochKeyHash: await sha256Hex(epochKey),
    previousManifestHash: state.manifest.manifestHash,
    createdAt: current.createdAt,
    updatedAt: now,
    members,
  }
  const wrappedKeys: Record<string, string> = {}
  for (const member of members) {
    wrappedKeys[member.id] = await wrapEpochKeyFor(owner, manifest, epochKey, member)
  }
  const signed = await signManifest(manifest, owner)
  return {
    manifest: signed,
    manifests: [...state.manifests, signed],
    epochs: [...state.epochs, { epoch: manifest.epoch, wrappedKeys }],
    records: [...state.records],
  }
}

export async function addProjectMember(
  owner: LocalIdentity,
  state: ProjectState,
  identity: PublicIdentity,
  now = Date.now(),
): Promise<ProjectState> {
  const current = await verifySignedManifest(state.manifest)
  if (current.ownerId !== owner.id) throw new Error('only the project owner can add members')
  const member = await memberFromIdentity(identity, 'member', now)
  if (current.members.some((entry) => entry.id === member.id)) throw new Error('member already exists')
  return advanceProjectEpoch(owner, state, [...current.members, member], now)
}

export async function removeProjectMember(
  owner: LocalIdentity,
  state: ProjectState,
  memberId: string,
  now = Date.now(),
): Promise<ProjectState> {
  const current = await verifySignedManifest(state.manifest)
  if (current.ownerId !== owner.id) throw new Error('only the project owner can remove members')
  if (memberId === current.ownerId) throw new Error('owner cannot be removed')
  if (!current.members.some((member) => member.id === memberId)) throw new Error('member not found')
  return advanceProjectEpoch(
    owner,
    state,
    current.members.filter((member) => member.id !== memberId),
    now,
  )
}

export async function rotateProjectKeys(
  owner: LocalIdentity,
  state: ProjectState,
  now = Date.now(),
): Promise<ProjectState> {
  const current = await verifySignedManifest(state.manifest)
  if (current.ownerId !== owner.id) throw new Error('only the project owner can rotate keys')
  return advanceProjectEpoch(owner, state, current.members, now)
}

function recordAad(record: Omit<ProjectRecord, 'iv' | 'ciphertext' | 'signature'>): Uint8Array {
  return encoder.encode(
    canonicalJson({
      version: record.version,
      id: record.id,
      projectId: record.projectId,
      epoch: record.epoch,
      manifestHash: record.manifestHash,
      authorId: record.authorId,
      createdAt: record.createdAt,
    }),
  )
}

function recordSignText(record: Omit<ProjectRecord, 'signature'>): string {
  return canonicalJson(record)
}

export async function createProjectRecord(
  identity: LocalIdentity,
  state: ProjectState,
  payload: string,
  now = Date.now(),
): Promise<ProjectRecord> {
  const manifest = await verifySignedManifest(state.manifest)
  const author = manifest.members.find((member) => member.id === identity.id)
  if (!author) throw new Error('author is not an active project member')
  const keys = await unlockEpochKeys(identity, state)
  const epochKey = keys.get(manifest.epoch)
  if (!epochKey) throw new Error('no epoch key available for current member')
  const core = {
    version: PROJECT_VERSION,
    id: bytesToHex(randomBytes(16)),
    projectId: manifest.projectId,
    epoch: manifest.epoch,
    manifestHash: state.manifest.manifestHash,
    authorId: identity.id,
    createdAt: now,
  } as const
  const iv = randomBytes(12)
  const ciphertext = await subtle().encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: recordAad(core) as BufferSource,
    },
    await subtle().importKey('raw', epochKey as BufferSource, 'AES-GCM', false, ['encrypt']),
    encoder.encode(payload),
  )
  const unsigned = {
    ...core,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  }
  return {
    ...unsigned,
    signature: await signText(identity.signingPrivateKey, recordSignText(unsigned)),
  }
}

export async function verifyProjectRecord(
  state: ProjectState,
  record: ProjectRecord,
  epochKey: Uint8Array,
  options: { allowHistoricalAuthor?: boolean } = {},
): Promise<string> {
  if (record.version !== PROJECT_VERSION) throw new Error('unsupported record version')
  if (record.projectId !== state.manifest.manifest.projectId) throw new Error('project id mismatch')
  const manifestEntry = state.manifests.find(
    (signed) => signed.manifestHash === record.manifestHash && signed.manifest.epoch === record.epoch,
  )
  if (!manifestEntry) throw new Error('manifest for record not found')
  await verifySignedManifest(manifestEntry)
  const historicalAuthor = manifestEntry.manifest.members.find((member) => member.id === record.authorId)
  if (!historicalAuthor) throw new Error('record author was not a member at that epoch')
  if (!options.allowHistoricalAuthor) {
    const activeAuthor = state.manifest.manifest.members.find((member) => member.id === record.authorId)
    if (!activeAuthor) throw new Error('record author is not an active member')
  }
  const signatureText = recordSignText({
    version: record.version,
    id: record.id,
    projectId: record.projectId,
    epoch: record.epoch,
    manifestHash: record.manifestHash,
    authorId: record.authorId,
    createdAt: record.createdAt,
    iv: record.iv,
    ciphertext: record.ciphertext,
  })
  if (!(await verifyText(historicalAuthor.signingKey, signatureText, record.signature))) {
    throw new Error('record signature invalid')
  }
  if ((await sha256Hex(epochKey)) !== manifestEntry.manifest.epochKeyHash) {
    throw new Error('epoch key does not match manifest')
  }
  try {
    const plaintext = await subtle().decrypt(
      {
        name: 'AES-GCM',
        iv: base64ToBytes(record.iv) as BufferSource,
        additionalData: recordAad(record) as BufferSource,
      },
      await subtle().importKey('raw', epochKey as BufferSource, 'AES-GCM', false, ['decrypt']),
      base64ToBytes(record.ciphertext) as BufferSource,
    )
    return decoder.decode(plaintext)
  } catch {
    throw new Error('record decrypt failed')
  }
}

export async function readProjectRecord(
  identity: LocalIdentity,
  state: ProjectState,
  record: ProjectRecord,
  options: { allowHistoricalAuthor?: boolean } = {},
): Promise<string> {
  const keys = await unlockEpochKeys(identity, state)
  const epochKey = keys.get(record.epoch)
  if (!epochKey) throw new Error('no epoch key available for record')
  return verifyProjectRecord(state, record, epochKey, options)
}

export async function mergeProjectRecords(
  identity: LocalIdentity,
  state: ProjectState,
  incoming: ProjectRecord[],
  options: { allowHistoricalAuthor?: boolean } = {},
): Promise<MergeResult> {
  await verifyManifestHistory(state.manifests)
  const keys = await unlockEpochKeys(identity, state)
  const existing = new Map(state.records.map((record) => [record.id, record]))
  const added: ProjectRecord[] = []
  const rejected: Array<{ id: string; reason: string }> = []
  for (const record of incoming) {
    const known = existing.get(record.id)
    if (known) {
      if (canonicalJson(known) !== canonicalJson(record)) {
        rejected.push({ id: record.id, reason: 'duplicate-id-conflict' })
      }
      continue
    }
    const epochKey = keys.get(record.epoch)
    if (!epochKey) {
      rejected.push({ id: record.id, reason: 'missing-epoch-key' })
      continue
    }
    try {
      await verifyProjectRecord(state, record, epochKey, options)
      existing.set(record.id, record)
      added.push(record)
    } catch (err) {
      rejected.push({
        id: record.id,
        reason: err instanceof Error ? err.message : 'invalid-record',
      })
    }
  }
  return {
    state: { ...state, records: [...state.records, ...added] },
    added,
    rejected,
  }
}

export async function mergeRemoteState(
  local: ProjectState,
  identity: LocalIdentity,
  remote: ProjectState,
): Promise<ProjectState> {
  await verifySignedManifest(local.manifest)
  await verifyManifestHistory(local.manifests)
  const remoteCurrent = await verifyManifestHistory(remote.manifests)
  if (remote.manifest.manifestHash !== remote.manifests[remote.manifests.length - 1].manifestHash) {
    throw new Error('remote manifest history mismatch')
  }
  if (remoteCurrent.manifestHash !== remote.manifest.manifestHash) {
    throw new Error('remote manifest mismatch')
  }
  const localIndex = remote.manifests.findIndex(
    (signed) => signed.manifestHash === local.manifest.manifestHash,
  )
  if (localIndex < 0) {
    const remoteInLocal = local.manifests.findIndex(
      (signed) => signed.manifestHash === remoteCurrent.manifestHash,
    )
    if (remoteInLocal < 0) {
      throw new Error('remote manifest history does not extend local state')
    }
    const prefixMatches = remote.manifests.every(
      (signed, index) => local.manifests[index]?.manifestHash === signed.manifestHash,
    )
    if (!prefixMatches) throw new Error('remote manifest history does not match local history')
    const merged = await mergeProjectRecords(identity, local, remote.records)
    return merged.state
  }
  if (remoteCurrent.manifest.epoch === local.manifest.manifest.epoch) {
    const merged = await mergeProjectRecords(identity, local, remote.records)
    return merged.state
  }
  const base: ProjectState = {
    manifest: remote.manifest,
    manifests: remote.manifests,
    epochs: remote.epochs,
    records: [],
  }
  const localMerge = await mergeProjectRecords(identity, base, local.records, {
    allowHistoricalAuthor: true,
  })
  const remoteMerge = await mergeProjectRecords(identity, localMerge.state, remote.records)
  return remoteMerge.state
}

async function encryptPayload(payload: string, passphrase: string, aad: string): Promise<string> {
  if (!passphrase) throw new Error('passphrase required')
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const baseKey = await subtle().importKey(
    'raw',
    encoder.encode(passphrase) as BufferSource,
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  const key = await subtle().deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: BACKUP_ITERATIONS, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
  const ciphertext = await subtle().encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      additionalData: encoder.encode(aad) as BufferSource,
    },
    key,
    encoder.encode(payload),
  )
  const envelope: BackupEnvelope = {
    version: BACKUP_VERSION,
    kdf: {
      name: 'PBKDF2',
      hash: 'SHA-256',
      iterations: BACKUP_ITERATIONS,
      salt: bytesToBase64(salt),
    },
    cipher: { name: 'AES-GCM', iv: bytesToBase64(iv) },
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  }
  return JSON.stringify(envelope)
}

async function decryptPayload(backup: string, passphrase: string, aad: string): Promise<string> {
  if (!passphrase) throw new Error('passphrase required')
  let envelope: BackupEnvelope
  try {
    envelope = JSON.parse(backup) as BackupEnvelope
  } catch {
    throw new Error('invalid backup payload')
  }
  if (
    envelope.version !== BACKUP_VERSION ||
    envelope.kdf?.name !== 'PBKDF2' ||
    envelope.kdf.hash !== 'SHA-256' ||
    envelope.kdf.iterations < 10_000 ||
    envelope.kdf.iterations > 1_000_000 ||
    envelope.cipher?.name !== 'AES-GCM'
  ) {
    throw new Error('unsupported backup format')
  }
  const salt = base64ToBytes(envelope.kdf.salt)
  const iv = base64ToBytes(envelope.cipher.iv)
  const baseKey = await subtle().importKey(
    'raw',
    encoder.encode(passphrase) as BufferSource,
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  const key = await subtle().deriveKey(
    { name: 'PBKDF2', salt: salt as BufferSource, iterations: envelope.kdf.iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  )
  try {
    const decrypted = await subtle().decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        additionalData: encoder.encode(aad) as BufferSource,
      },
      key,
      base64ToBytes(envelope.ciphertext) as BufferSource,
    )
    return decoder.decode(decrypted)
  } catch {
    throw new Error('backup decrypt failed')
  }
}

export async function exportIdentityBackup(
  identity: LocalIdentity,
  passphrase: string,
): Promise<string> {
  await verifyLocalIdentity(identity)
  return encryptPayload(
    JSON.stringify({ version: BACKUP_VERSION, identity }),
    passphrase,
    IDENTITY_BACKUP_AAD,
  )
}

export async function restoreIdentityBackup(
  backup: string,
  passphrase: string,
): Promise<LocalIdentity> {
  const plaintext = await decryptPayload(backup, passphrase, IDENTITY_BACKUP_AAD)
  let parsed: { version?: number; identity?: LocalIdentity }
  try {
    parsed = JSON.parse(plaintext) as typeof parsed
  } catch {
    throw new Error('invalid identity backup content')
  }
  if (parsed.version !== BACKUP_VERSION || !parsed.identity) {
    throw new Error('invalid identity backup content')
  }
  await verifyLocalIdentity(parsed.identity)
  return parsed.identity
}

export async function importProjectState(
  identity: LocalIdentity,
  incoming: ProjectState,
  local?: ProjectState,
): Promise<ProjectState> {
  await verifyLocalIdentity(identity)
  if (local) {
    if (local.manifest.manifest.projectId !== incoming.manifest.manifest.projectId) {
      throw new Error('project id mismatch')
    }
    return mergeRemoteState(local, identity, incoming)
  }
  if (!incoming || !incoming.manifest || !Array.isArray(incoming.manifests) || !Array.isArray(incoming.epochs)) {
    throw new Error('invalid project package')
  }
  const current = await verifyManifestHistory(incoming.manifests)
  if (current.manifestHash !== incoming.manifest.manifestHash) {
    throw new Error('project package manifest mismatch')
  }
  const active = current.manifest.members.find(
    (member) =>
      member.id === identity.id &&
      canonicalJson(member.signingKey) === canonicalJson(identity.signingKey) &&
      canonicalJson(member.agreementKey) === canonicalJson(identity.agreementKey),
  )
  if (!active) throw new Error('identity is not an active project member')
  const keys = await unlockEpochKeys(identity, incoming)
  if (!keys.has(current.manifest.epoch)) throw new Error('current epoch key missing')
  if (!Array.isArray(incoming.records)) throw new Error('invalid project package records')
  const ids = new Set<string>()
  for (const record of incoming.records) {
    if (!record || typeof record.id !== 'string' || ids.has(record.id)) {
      throw new Error('invalid project package records')
    }
    ids.add(record.id)
  }
  return incoming
}

export async function exportEncryptedBackup(
  identity: LocalIdentity,
  state: ProjectState,
  passphrase: string,
): Promise<string> {
  await verifyLocalIdentity(identity)
  await verifyManifestHistory(state.manifests)
  if (
    state.manifests[state.manifests.length - 1]?.manifestHash !== state.manifest.manifestHash ||
    (await verifySignedManifest(state.manifest)).projectId !== state.manifest.manifest.projectId
  ) {
    throw new Error('state manifest is not the current manifest')
  }
  const payload = JSON.stringify({ version: BACKUP_VERSION, identity, state })
  return encryptPayload(payload, passphrase, BACKUP_AAD)
}

export async function restoreEncryptedBackup(
  backup: string,
  passphrase: string,
): Promise<{ identity: LocalIdentity; state: ProjectState }> {
  const plaintext = await decryptPayload(backup, passphrase, BACKUP_AAD)
  let parsed: { version?: number; identity?: LocalIdentity; state?: ProjectState }
  try {
    parsed = JSON.parse(plaintext) as typeof parsed
  } catch {
    throw new Error('invalid backup content')
  }
  if (parsed.version !== BACKUP_VERSION || !parsed.identity || !parsed.state) {
    throw new Error('invalid backup content')
  }
  await verifyLocalIdentity(parsed.identity)
  await verifyManifestHistory(parsed.state.manifests)
  if (
    parsed.state.manifests[parsed.state.manifests.length - 1]?.manifestHash !==
      parsed.state.manifest.manifestHash ||
    (await verifySignedManifest(parsed.state.manifest)).projectId !==
      parsed.state.manifest.manifest.projectId
  ) {
    throw new Error('backup manifest mismatch')
  }
  const knownMember = parsed.state.manifests.some((signed) =>
    signed.manifest.members.some(
      (member) =>
        member.id === parsed.identity?.id &&
        canonicalJson(member.signingKey) === canonicalJson(parsed.identity?.signingKey ?? {}) &&
        canonicalJson(member.agreementKey) === canonicalJson(parsed.identity?.agreementKey ?? {}),
    ),
  )
  if (!knownMember) throw new Error('backup identity is not a project member')
  return { identity: parsed.identity, state: parsed.state }
}
