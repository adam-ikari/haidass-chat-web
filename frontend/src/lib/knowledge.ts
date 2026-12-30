import { getActiveEmbeddings } from './memory'

export interface KnowledgeEntry {
  id: string
  title: string
  text: string
  source: string
  version: string
}

export interface KnowledgePackDef {
  id: string
  name: string
  description: string
  version: string
  language: string
  format: 'jsonl'
  file: string
  bytes: number
  entryCount: number
  source: string
  essential?: boolean
}

export interface KnowledgeManifest {
  version: number
  packs: KnowledgePackDef[]
}

export interface InstalledKnowledgePack extends KnowledgePackDef {
  installedAt: number
  enabled: boolean
  embedderId: string
  dim: number
}

export interface KnowledgePackState {
  def: KnowledgePackDef
  installed: InstalledKnowledgePack | null
  updateAvailable: boolean
}

export interface KnowledgeHit {
  packId: string
  entryId: string
  title: string
  text: string
  source: string
  version: string
  score: number
}

interface StoredEntry extends KnowledgeEntry {
  key: string
  packId: string
  dim: number
  embedderId: string
  vec: Float32Array
}

const DB_NAME = 'haidass-knowledge-v1'
const DB_VERSION = 1
const PACK_STORE = 'packs'
const ENTRY_STORE = 'entries'
const MANIFEST_URL = 'knowledge/manifest.json'

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'))
      return
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION)
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(PACK_STORE)) {
        db.createObjectStore(PACK_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(ENTRY_STORE)) {
        const store = db.createObjectStore(ENTRY_STORE, { keyPath: 'key' })
        store.createIndex('packId', 'packId', { unique: false })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB open failed'))
  })
}

function requestToPromise<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'))
  })
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'))
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'))
  })
}

async function getAllPacks(): Promise<InstalledKnowledgePack[]> {
  const db = await openDb()
  const tx = db.transaction(PACK_STORE, 'readonly')
  const all = await requestToPromise(tx.objectStore(PACK_STORE).getAll() as IDBRequest<InstalledKnowledgePack[]>)
  db.close()
  return all
}

async function getAllEntries(): Promise<StoredEntry[]> {
  const db = await openDb()
  const tx = db.transaction(ENTRY_STORE, 'readonly')
  const all = await requestToPromise(tx.objectStore(ENTRY_STORE).getAll() as IDBRequest<StoredEntry[]>)
  db.close()
  return all
}

export async function fetchKnowledgeManifest(): Promise<KnowledgeManifest> {
  const url = new URL(MANIFEST_URL, document.baseURI).href
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`knowledge manifest: HTTP ${res.status}`)
  const json = (await res.json()) as Partial<KnowledgeManifest>
  if (!Array.isArray(json.packs)) throw new Error('knowledge manifest invalid')
  const packs = json.packs
    .filter(
      (p): p is KnowledgePackDef =>
        !!p &&
        typeof p.id === 'string' &&
        typeof p.name === 'string' &&
        typeof p.version === 'string' &&
        typeof p.file === 'string' &&
        typeof p.bytes === 'number' &&
        typeof p.entryCount === 'number' &&
        typeof p.source === 'string' &&
        p.format === 'jsonl',
    )
    .map((p) => ({ ...p, essential: p.essential === true }))
  return { version: typeof json.version === 'number' ? json.version : 1, packs }
}

export async function getKnowledgePackStates(): Promise<KnowledgePackState[]> {
  const [manifest, installed] = await Promise.all([
    fetchKnowledgeManifest(),
    getAllPacks().catch(() => [] as InstalledKnowledgePack[]),
  ])
  const byId = new Map(installed.map((p) => [p.id, p]))
  return manifest.packs.map((def) => {
    const current = byId.get(def.id) ?? null
    return {
      def,
      installed: current,
      updateAvailable: !!current && current.version !== def.version,
    }
  })
}

function parseJsonl(text: string, pack: KnowledgePackDef): KnowledgeEntry[] {
  const entries: KnowledgeEntry[] = []
  const seen = new Set<string>()
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    if (!line) continue
    let raw: unknown
    try {
      raw = JSON.parse(line)
    } catch {
      throw new Error(`${pack.file}: invalid JSON on line ${i + 1}`)
    }
    const r = raw as Partial<KnowledgeEntry>
    if (
      !r ||
      typeof r.id !== 'string' ||
      typeof r.title !== 'string' ||
      typeof r.text !== 'string' ||
      typeof r.source !== 'string' ||
      typeof r.version !== 'string' ||
      !r.id.trim() ||
      !r.text.trim() ||
      !r.source.trim() ||
      !r.version.trim()
    ) {
      throw new Error(`${pack.file}: missing source/version/text on line ${i + 1}`)
    }
    if (seen.has(r.id)) throw new Error(`${pack.file}: duplicate id ${r.id}`)
    seen.add(r.id)
    entries.push({
      id: r.id,
      title: r.title,
      text: r.text,
      source: r.source,
      version: r.version,
    })
  }
  if (!entries.length) throw new Error(`${pack.file}: empty knowledge pack`)
  return entries
}

function normalize(v: number[]): number[] {
  let sum = 0
  for (const x of v) sum += x * x
  if (!sum) return v
  const inv = 1 / Math.sqrt(sum)
  return v.map((x) => x * inv)
}

function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let dot = 0
  let na = 0
  let nb = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) {
    dot += a[i] * b[i]
    na += a[i] * a[i]
    nb += b[i] * b[i]
  }
  if (!na || !nb) return 0
  return dot / Math.sqrt(na * nb)
}

export interface InstallCallbacks {
  onProgress?: (got: number, total: number) => void
}

/** Download one pack on user click, verify size, embed with local BGE, store in IndexedDB. */
export async function installKnowledgePack(
  pack: KnowledgePackDef,
  callbacks?: InstallCallbacks,
): Promise<InstalledKnowledgePack> {
  const active = getActiveEmbeddings()
  if (!active) throw new Error('embedding model is not ready')
  const url = new URL(`knowledge/${pack.file}`, document.baseURI).href
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`${pack.file}: HTTP ${res.status}`)
  const total = pack.bytes || Number(res.headers.get('content-length')) || 0
  callbacks?.onProgress?.(0, total)
  let bytes: Uint8Array
  if (res.body) {
    const reader = res.body.getReader()
    const chunks: Uint8Array[] = []
    let got = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      got += value.byteLength
      callbacks?.onProgress?.(got, total)
    }
    bytes = new Uint8Array(got)
    let pos = 0
    for (const chunk of chunks) {
      bytes.set(chunk, pos)
      pos += chunk.byteLength
    }
  } else {
    bytes = new Uint8Array(await res.arrayBuffer())
  }
  if (pack.bytes && bytes.byteLength !== pack.bytes) {
    throw new Error(`${pack.file}: size mismatch (${bytes.byteLength} != ${pack.bytes})`)
  }
  const text = new TextDecoder().decode(bytes)
  const entries = parseJsonl(text, pack)
  const vectors = await active.embeddings.embedDocuments(
    entries.map((e) => `${e.title}\n${e.text}`),
  )
  const stored: StoredEntry[] = entries.map((entry, i) => ({
    ...entry,
    version: entry.version || pack.version,
    source: entry.source || pack.source,
    key: `${pack.id}:${entry.id}`,
    packId: pack.id,
    dim: active.dim,
    embedderId: active.id,
    vec: new Float32Array(normalize(vectors[i] ?? [])),
  }))
  const record: InstalledKnowledgePack = {
    ...pack,
    installedAt: Date.now(),
    enabled: true,
    embedderId: active.id,
    dim: active.dim,
  }

  const db = await openDb()
  const tx = db.transaction([PACK_STORE, ENTRY_STORE], 'readwrite')
  const entryStore = tx.objectStore(ENTRY_STORE)
  const index = entryStore.index('packId')
  const oldKeysReq = index.getAllKeys(IDBKeyRange.only(pack.id))
  const oldKeys = await requestToPromise(oldKeysReq)
  for (const key of oldKeys) entryStore.delete(key)
  for (const item of stored) entryStore.put(item)
  tx.objectStore(PACK_STORE).put(record)
  await txDone(tx)
  db.close()
  return record
}

/** Install the essential packs bundled with the first model download for this language. */
export async function installEssentialKnowledgePacks(
  language: string,
  onProgress?: (got: number, total: number) => void,
): Promise<number> {
  const flagKey = `hd-essential-knowledge-${language}`
  let seenBefore = false
  try {
    seenBefore = localStorage.getItem(flagKey) === '1'
  } catch {
    // storage disabled: still install when possible
  }
  const states = await getKnowledgePackStates()
  let installed = 0
  for (const state of states) {
    if (!state.def.essential || state.def.language !== language) continue
    if (state.installed) {
      // Content changes always bump the pack version; refresh installed packs in place.
      if (state.installed.version === state.def.version) continue
      const wasEnabled = state.installed.enabled
      await installKnowledgePack(state.def, {
        onProgress: (got, total) => onProgress?.(got, total),
      })
      if (!wasEnabled) await setKnowledgePackEnabled(state.def.id, false)
      installed++
      continue
    }
    // Respect a deliberate delete after the first install.
    if (seenBefore) continue
    await installKnowledgePack(state.def, {
      onProgress: (got, total) => onProgress?.(got, total),
    })
    installed++
  }
  try {
    localStorage.setItem(flagKey, '1')
  } catch {
    // ignore storage failures
  }
  return installed
}

export async function setKnowledgePackEnabled(packId: string, enabled: boolean): Promise<void> {
  const db = await openDb()
  const tx = db.transaction(PACK_STORE, 'readwrite')
  const store = tx.objectStore(PACK_STORE)
  const current = await requestToPromise(store.get(packId) as IDBRequest<InstalledKnowledgePack | undefined>)
  if (current) store.put({ ...current, enabled })
  await txDone(tx)
  db.close()
}

export async function deleteKnowledgePack(packId: string): Promise<void> {
  const db = await openDb()
  const tx = db.transaction([PACK_STORE, ENTRY_STORE], 'readwrite')
  tx.objectStore(PACK_STORE).delete(packId)
  const entryStore = tx.objectStore(ENTRY_STORE)
  const keys = await requestToPromise(entryStore.index('packId').getAllKeys(IDBKeyRange.only(packId)))
  for (const key of keys) entryStore.delete(key)
  await txDone(tx)
  db.close()
}

export async function hasEnabledKnowledgePacks(): Promise<boolean> {
  try {
    const packs = await getAllPacks()
    return packs.some((p) => p.enabled)
  } catch {
    return false
  }
}

/**
 * Re-embed installed packs whose vectors came from an older embedding model.
 * Pack text is already stored locally, so no download is needed.
 */
export async function refreshKnowledgeEmbeddings(): Promise<void> {
  const active = getActiveEmbeddings()
  if (!active) return
  let packs: InstalledKnowledgePack[]
  let entries: StoredEntry[]
  try {
    ;[packs, entries] = await Promise.all([getAllPacks(), getAllEntries()])
  } catch {
    return
  }
  const stale = packs.filter((pack) => pack.embedderId !== active.id || pack.dim !== active.dim)
  if (!stale.length) return
  const updates: { pack: InstalledKnowledgePack; entries: StoredEntry[]; vectors: number[][] }[] = []
  for (const pack of stale) {
    const own = entries.filter((entry) => entry.packId === pack.id)
    if (!own.length) {
      updates.push({ pack, entries: own, vectors: [] })
      continue
    }
    try {
      const vectors = await active.embeddings.embedDocuments(
        own.map((entry) => `${entry.title}\n${entry.text}`),
      )
      if (vectors.length !== own.length) continue
      updates.push({ pack, entries: own, vectors })
    } catch {
      // Leave this pack untouched; a later load retries the migration.
    }
  }
  if (!updates.length) return
  const db = await openDb()
  const tx = db.transaction([PACK_STORE, ENTRY_STORE], 'readwrite')
  const packStore = tx.objectStore(PACK_STORE)
  const entryStore = tx.objectStore(ENTRY_STORE)
  for (const update of updates) {
    packStore.put({ ...update.pack, embedderId: active.id, dim: active.dim })
    update.entries.forEach((entry, index) => {
      const vector = normalize(update.vectors[index] ?? [])
      entryStore.put({
        ...entry,
        embedderId: active.id,
        dim: active.dim,
        vec: new Float32Array(vector),
      } satisfies StoredEntry)
    })
  }
  await txDone(tx)
  db.close()
}

export async function retrieveKnowledge(query: string, topK = 3): Promise<KnowledgeHit[]> {
  const active = getActiveEmbeddings()
  if (!active || !query.trim()) return []
  let packs: InstalledKnowledgePack[]
  let entries: StoredEntry[]
  try {
    ;[packs, entries] = await Promise.all([getAllPacks(), getAllEntries()])
  } catch {
    return []
  }
  const enabledPacks = new Set(packs.filter((p) => p.enabled).map((p) => p.id))
  if (!enabledPacks.size) return []
  const eligible = entries.filter(
    (e) => enabledPacks.has(e.packId) && e.embedderId === active.id && e.dim === active.dim && e.vec?.length,
  )
  if (!eligible.length) return []
  let queryVec: number[]
  try {
    queryVec = normalize(await active.embeddings.embedQuery(query))
  } catch {
    return []
  }
  const threshold = active.id.startsWith('bge-') ? 0.42 : 0.16
  const hits = eligible
    .map((e) => ({
      packId: e.packId,
      entryId: e.id,
      title: e.title,
      text: e.text,
      source: e.source,
      version: e.version,
      score: cosine(queryVec, e.vec),
    }))
    .filter((h) => h.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, Math.max(1, topK))
  return hits
}

export function buildKnowledgeBlock(hits: KnowledgeHit[]): string {
  if (!hits.length) return ''
  return hits
    .map(
      (h) =>
        `- [${h.title}] ${h.text}（来源：${h.source}；版本：${h.version}）`,
    )
    .join('\n')
}

export function formatPackSize(bytes: number): string {
  // Always show MB for pack download decisions; small packs show at least 0.01 MB.
  const mb = bytes / 1e6
  return `${(Math.max(0.01, mb)).toFixed(2)} MB`
}
